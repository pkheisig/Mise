import {integration} from './integrations.js'
import {DurableObject} from 'cloudflare:workers'
import {validRecord} from './validate.js'
import {readAH} from './ah.js'
import {media} from './media.js'

const MAX_BODY_BYTES=900000
const MAX_UPDATES=200
const ID_RE=/^([a-z]+):[a-zA-Z0-9._-]{1,125}$/
const SINCE_RE=/^\d+$/
const KEY_RE=/^Bearer ([0-9a-f]{64})$/
const HEADERS={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const JSON_HEADERS={'Content-Type':'application/json; charset=utf-8',...HEADERS}
const encoder=new TextEncoder()

const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:JSON_HEADERS})
const rawJson=(text,status=200)=>new Response(text,{status,headers:JSON_HEADERS})
const noContent=()=>new Response(null,{status:204,headers:HEADERS})

const AH_CACHE_TTL=300000
const AH_CACHE_MAX=64
const ahCache=new Map()
const ahInflight=new Map()

async function cachedReadAH(q){
  const key=q.trim()
  const now=Date.now()
  const hit=ahCache.get(key)
  if(hit){
    if(hit.expires>now){
      ahCache.delete(key)
      ahCache.set(key,hit)
      return hit.body
    }
    ahCache.delete(key)
  }
  let pending=ahInflight.get(key)
  if(!pending){
    pending=readAH(q).then(data=>{
      const body=JSON.stringify(data)
      if(ahCache.size>=AH_CACHE_MAX)ahCache.delete(ahCache.keys().next().value)
      ahCache.set(key,{body,expires:Date.now()+AH_CACHE_TTL})
      return body
    }).finally(()=>ahInflight.delete(key))
    ahInflight.set(key,pending)
  }
  return pending
}

function encodeSyncResponse(rev,rows,conflicts,applied){
  let out='{"rev":'+rev+',"rows":['
  for(let i=0;i<rows.length;i++){
    if(i)out+=','
    const r=rows[i]
    out+='{"id":'+JSON.stringify(r.id)+',"rev":'+r.rev+',"value":'+r.val+'}'
  }
  out+='],"conflicts":'+JSON.stringify(conflicts)
  if(applied!==undefined)out+=',"applied":'+JSON.stringify(applied)
  return out+'}'
}

export class Kitchen extends DurableObject {
  constructor(ctx,env){
    super(ctx,env)
    this.sql=ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, rev INTEGER UNIQUE, val TEXT)')
    this.rev=this.sql.exec('SELECT max(rev) AS n FROM items').toArray()[0]?.n||0
  }
  readRows(since){
    return this.sql.exec('SELECT id,rev,val FROM items WHERE rev>? ORDER BY rev',since).toArray()
  }
  async fetch(req){
    if(new URL(req.url).pathname!=='/api/sync')return integration(this,req)
    if(req.method==='GET'){
      const u=new URL(req.url)
      const rawSince=u.searchParams.get('since')
      if(!rawSince||!SINCE_RE.test(rawSince))return json({},400)
      const since=Number(rawSince)
      if(!Number.isSafeInteger(since))return json({},400)
      if(since>this.rev)return json({},409)
      if(since===this.rev)return noContent()
      return rawJson(encodeSyncResponse(this.rev,this.readRows(since),[]))
    }

    const text=await req.text()
    if(text.length>MAX_BODY_BYTES||(text.length>225000&&encoder.encode(text).length>MAX_BODY_BYTES))return json({},413)
    let body
    try{body=JSON.parse(text)}catch{return json({},400)}
    if(!body||typeof body!=='object'||Array.isArray(body))return json({},400)
    const {since,updates,compact}=body
    if(!Number.isSafeInteger(since)||since<0||!Array.isArray(updates)||updates.length>MAX_UPDATES||
      updates.some(x=>!x||typeof x!=='object'||typeof x.id!=='string'||!ID_RE.test(x.id)||!Number.isSafeInteger(x.rev)||x.rev<0||!validRecord(x)))return json({},400)

    const isCompact=compact===true
    if(updates.length===0){
      if(since>this.rev)return json({},409)
      if(since===this.rev)return isCompact?noContent():rawJson('{"rev":'+this.rev+',"rows":[],"conflicts":[]}')
      return rawJson(encodeSyncResponse(this.rev,this.readRows(since),[],isCompact?{}:undefined))
    }

    const payloads=updates.map(x=>JSON.stringify(x.value))
    let result
    try{
      result=this.ctx.storage.transactionSync(()=>{
        const startRev=this.rev
        let rev=startRev
        if(since>rev)return {status:409}

        const existing=new Map()
        const uniqueIds=updates.length===1?[updates[0].id]:[...new Set(updates.map(x=>x.id))]
        for(let i=0;i<uniqueIds.length;i+=90){
          const chunk=uniqueIds.slice(i,i+90)
          const placeholders=chunk.map(()=>'?').join(',')
          for(const row of this.sql.exec(`SELECT id,rev,val FROM items WHERE id IN (${placeholders})`,...chunk).toArray()){
            existing.set(row.id,row)
          }
        }

        const conflicts=[]
        const conflictSet=new Set()
        const applied=isCompact?Object.create(null):null
        const conflictMissing=[]
        const conflictMissingSet=new Set()

        for(let i=0;i<updates.length;i++){
          const x=updates[i]
          const prev=existing.get(x.id)
          const data=payloads[i]
          if(prev&&prev.val===data){
            if(isCompact&&!conflictSet.has(x.id))applied[x.id]=prev.rev
            continue
          }
          if((prev?.rev||0)!==x.rev){
            if(!conflictSet.has(x.id)){
              conflictSet.add(x.id)
              conflicts.push(x.id)
            }
            if(isCompact)delete applied[x.id]
            if(prev&&prev.rev<=since&&!conflictMissingSet.has(x.id)){
              conflictMissingSet.add(x.id)
              conflictMissing.push(prev)
            }
            continue
          }
          rev++
          this.sql.exec('INSERT OR REPLACE INTO items (id,rev,val) VALUES (?,?,?)',x.id,rev,data)
          existing.set(x.id,{id:x.id,rev,val:data})
          if(isCompact&&!conflictSet.has(x.id))applied[x.id]=rev
        }

        let rows
        if(isCompact&&since===startRev){
          rows=[]
          if(conflictSet.size){
            for(const cid of conflictSet){
              const cur=existing.get(cid)
              if(cur&&cur.rev>since)rows.push(cur)
            }
            rows.sort((a,b)=>a.rev-b.rev)
          }
        }else if(rev===since){
          rows=[]
        }else{
          const fetched=this.readRows(since)
          rows=isCompact?fetched.filter(r=>!Object.hasOwn(applied,r.id)):fetched
        }
        if(conflictMissing.length)rows=[...conflictMissing,...rows]
        return {status:200,rev,rows,conflicts,applied:isCompact?applied:undefined}
      })
    }catch(err){
      this.rev=this.sql.exec('SELECT max(rev) AS n FROM items').toArray()[0]?.n||0
      throw err
    }

    if(result.status===409)return json({},409)
    this.rev=result.rev
    return rawJson(encodeSyncResponse(result.rev,result.rows,result.conflicts,result.applied))
  }
}

export default {
  async fetch(req,env){
    const u=new URL(req.url)
    if(!u.pathname.startsWith('/api/')&&u.pathname!=='/mcp')return env.ASSETS.fetch(req)
    const origin=req.headers.get('Origin')
    if(origin&&origin!==u.origin)return json({},403)
    if(u.pathname==='/mcp'||u.pathname==='/api/claim'){
      if(req.method!=='POST')return json({},405)
      const token=req.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})[.]([0-9a-f]{64})$/)
      if(!token)return json({},401)
      try{return await env.KITCHENS.get(env.KITCHENS.idFromString(token[1])).fetch(req)}catch{return json({},401)}
    }
    const key=req.headers.get('Authorization')?.match(KEY_RE)?.[1]
    if(!key)return json({},403)
    if(['/api/connections','/api/transfer'].includes(u.pathname))return env.KITCHENS.get(env.KITCHENS.idFromName(key)).fetch(req)
    if(u.pathname==='/api/barcode'&&(req.method==='GET'||req.method==='POST')){
      return media(req,env)
    }
    if(u.pathname==='/api/ah'&&req.method==='GET'){
      try{return rawJson(await cachedReadAH(u.searchParams.get('q')||''))}
      catch{return json({error:'AH unavailable'},502)}
    }
    if(u.pathname!=='/api/sync')return json({},404)
    if(req.method==='GET'){
      const rawSince=u.searchParams.get('since')
      if(!rawSince||!SINCE_RE.test(rawSince)||!Number.isSafeInteger(Number(rawSince)))return json({},400)
    }else if(req.method==='POST'){
      if(!req.headers.get('content-type')?.startsWith('application/json'))return json({},415)
      const cl=req.headers.get('content-length')
      if(cl!==null&&(!SINCE_RE.test(cl)||Number(cl)>MAX_BODY_BYTES))return json({},413)
    }else{
      return json({},404)
    }
    const id=env.KITCHENS.idFromName(key)
    try{return await env.KITCHENS.get(id).fetch(req)}catch{return json({},500)}
  }
}
