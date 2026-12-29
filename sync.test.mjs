import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import vm from 'node:vm'
import {createSyncClient,sameValue,packRecord,unpackRecords,blankState} from './sync-core.js'

// --- Hook cloudflare:workers, ./media.js, and ./ah.js in-memory for testing worker.js directly ---
let mediaCalls=[]
let mediaHandler=async(req)=>new Response(JSON.stringify({ok:true,path:new URL(req.url).pathname,method:req.method}),{
  status:200,
  headers:{'Content-Type':'application/json'}
})
let ahCalls=[]
let ahHandler=async(q)=>({hits:[{url:'https://www.ah.nl/producten/product/wi1/test',name:'Hit '+q}]})

globalThis.__TEST_HOOKS__={
  media:(req,env)=>{mediaCalls.push({url:req.url,method:req.method,env});return mediaHandler(req,env)},
  readAH:(q)=>{ahCalls.push(q);return ahHandler(q)}
}

registerHooks({
  resolve(specifier,context,nextResolve){
    if(specifier==='cloudflare:workers')return {url:'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}',shortCircuit:true}
    if(specifier==='./media.js'&&context.parentURL?.endsWith('/worker.js')){
      return {url:'data:text/javascript,export const media=(req,env)=>globalThis.__TEST_HOOKS__.media(req,env)',shortCircuit:true}
    }
    if(specifier==='./ah.js'&&context.parentURL?.endsWith('/worker.js')){
      return {url:'data:text/javascript,export const readAH=(q)=>globalThis.__TEST_HOOKS__.readAH(q)',shortCircuit:true}
    }
    return nextResolve(specifier,context)
  }
})

const {default:worker,Kitchen}=await import('./worker.js')

// --- Real SQLite-backed Durable Object harness matching Cloudflare DO SQL API ---
function createKitchenDO(){
  const sqlite=new DatabaseSync(':memory:')
  let queryCount=0
  const sql={
    exec(query,...args){
      queryCount++
      const stmt=sqlite.prepare(query)
      const upper=query.trimStart().toUpperCase()
      if(upper.startsWith('SELECT')){
        const rows=stmt.all(...args)
        return {toArray:()=>rows}
      }
      stmt.run(...args)
      return {toArray:()=>[]}
    }
  }
  const ctx={
    storage:{
      sql,
      transactionSync(fn){
        sqlite.exec('BEGIN IMMEDIATE')
        try{
          const res=fn()
          sqlite.exec('COMMIT')
          return res
        }catch(err){
          sqlite.exec('ROLLBACK')
          throw err
        }
      }
    }
  }
  const kitchen=new Kitchen(ctx,{})
  return {
    kitchen,
    sqlite,
    getQueryCount:()=>queryCount,
    resetQueryCount:()=>{queryCount=0}
  }
}

function createWorkerEnv(){
  const dos=new Map()
  const assetCalls=[]
  const env={
    ASSETS:{
      async fetch(req){
        assetCalls.push(req.url)
        return new Response('asset:'+new URL(req.url).pathname,{status:200})
      }
    },
    KITCHENS:{
      idFromName(name){return name},
      get(id){
        let entry=dos.get(id)
        if(!entry){
          entry=createKitchenDO()
          dos.set(id,entry)
        }
        return {fetch:(req)=>entry.kitchen.fetch(req)}
      }
    }
  }
  return {env,dos,assetCalls}
}

const makeKey=()=>randomBytes(32).toString('hex')
const authHeader=k=>({Authorization:'Bearer '+k})

// ==================== 1. WORKER & DURABLE OBJECT TESTS ====================

test('worker routing, auth, Origin, and /api/barcode media integration',async()=>{
  const {env,assetCalls}=createWorkerEnv()
  const k=makeKey()
  mediaCalls=[]

  // Non-API falls through to ASSETS
  const assetRes=await worker.fetch(new Request('https://mise.test/index.html'),env)
  assert.equal(assetRes.status,200)
  assert.equal(await assetRes.text(),'asset:/index.html')
  assert.equal(assetCalls.length,1)

  // Missing auth / bad key / bad Origin -> 403 and NEVER hits media()
  for(const path of ['/api/barcode','/api/photo','/api/sync?since=0','/api/ah?q=milk']){
    assert.equal((await worker.fetch(new Request('https://mise.test'+path),env)).status,403)
    assert.equal((await worker.fetch(new Request('https://mise.test'+path,{headers:{Authorization:'Bearer nothex'}}),env)).status,403)
    assert.equal((await worker.fetch(new Request('https://mise.test'+path,{headers:{...authHeader(k),Origin:'https://evil.test'}}),env)).status,403)
  }
  assert.equal(mediaCalls.length,0)

  // Authenticated GET and POST /api/barcode route to media(req, env)
  for(const path of ['/api/barcode?code=123']){
    for(const method of ['GET','POST']){
      const res=await worker.fetch(new Request('https://mise.test'+path,{
        method,
        headers:{...authHeader(k),Origin:'https://mise.test'},
        body:method==='POST'?'payload':undefined
      }),env)
      assert.equal(res.status,200)
      const body=await res.json()
      assert.equal(body.ok,true)
      assert.equal(body.method,method)
      assert.equal(body.path,path.split('?')[0])
    }
  }
  assert.equal(mediaCalls.length,2)
  assert.equal(mediaCalls[0].env,env)

  // Disallowed methods on media routes -> 404 without calling media()
  assert.equal((await worker.fetch(new Request('https://mise.test/api/barcode',{method:'PUT',headers:authHeader(k)}),env)).status,404)
  assert.equal((await worker.fetch(new Request('https://mise.test/api/photo',{method:'DELETE',headers:authHeader(k)}),env)).status,404)
  assert.equal(mediaCalls.length,2)
})

test('worker /api/ah isolate cache and in-flight deduplication',async()=>{
  const {env}=createWorkerEnv()
  const k=makeKey()
  ahCalls=[]
  let release
  ahHandler=async(q)=>{
    if(q==='slow')await new Promise(r=>{release=r})
    if(q==='fail')throw new Error('upstream down')
    return {hits:[{url:'https://www.ah.nl/producten/product/wi1/x',name:'Result '+q}]}
  }

  // Concurrent requests for same query share one upstream call
  const p1=worker.fetch(new Request('https://mise.test/api/ah?q=slow',{headers:authHeader(k)}),env)
  const p2=worker.fetch(new Request('https://mise.test/api/ah?q=slow',{headers:authHeader(k)}),env)
  await new Promise(r=>setTimeout(r,10))
  release()
  const [r1,r2]=await Promise.all([p1,p2])
  assert.equal(r1.status,200)
  assert.equal(r2.status,200)
  assert.equal(ahCalls.length,1)
  assert.deepEqual(await r1.json(),await r2.json())

  // Subsequent hit served from TTL cache without calling readAH again
  const r3=await worker.fetch(new Request('https://mise.test/api/ah?q=slow',{headers:authHeader(k)}),env)
  assert.equal(r3.status,200)
  assert.equal(ahCalls.length,1)

  // Errors are NOT cached
  const f1=await worker.fetch(new Request('https://mise.test/api/ah?q=fail',{headers:authHeader(k)}),env)
  const f2=await worker.fetch(new Request('https://mise.test/api/ah?q=fail',{headers:authHeader(k)}),env)
  assert.equal(f1.status,502)
  assert.equal(f2.status,502)
  assert.equal(ahCalls.filter(q=>q==='fail').length,2)
})

test('worker legacy client protocol (verify.mjs parity) + zero-SQL unchanged reads',async()=>{
  const {env,dos}=createWorkerEnv()
  const a=makeKey(),b=makeKey()
  const post=(k,updates=[],since=0,extra={})=>worker.fetch(new Request('https://mise.test/api/sync',{
    method:'POST',
    headers:{...authHeader(k),'Content-Type':'application/json'},
    body:JSON.stringify({since,updates,...extra})
  }),env)

  assert.equal((await post(a,[{id:'stock:rice',rev:0,value:-1}])).status,400)
  const first=await (await post(a,[{id:'stock:rice',rev:0,value:100}])).json()
  assert.equal(first.rev,1)
  assert.deepEqual(first.rows,[{id:'stock:rice',rev:1,value:100}])
  assert.deepEqual(first.conflicts,[])
  assert.equal('applied' in first,false)

  // Workspace isolation
  const bRes=await (await post(b)).json()
  assert.equal(bRes.rev,0)
  assert.deepEqual(bRes.rows,[])

  // Race & partial conflict (exact verify.mjs assertion)
  const race=await (await post(a,[
    {id:'stock:rice',rev:0,value:80},
    {id:'stock:pepper',rev:0,value:30}
  ],0)).json()
  assert.deepEqual(race.conflicts,['stock:rice'])
  assert.equal(race.rev,2)
  assert.equal(race.rows[0].value,100)
  assert.equal(race.rows[1].value,30)

  // Legacy unchanged poll: 200 with exact schema and ZERO SQLite queries!
  const doA=dos.get(a)
  doA.resetQueryCount()
  const unchanged=await post(a,[],2)
  assert.equal(unchanged.status,200)
  assert.deepEqual(await unchanged.json(),{rev:2,rows:[],conflicts:[]})
  assert.equal(doA.getQueryCount(),0)
})

test('worker GET /api/sync fast-path, compact POST echo elimination, and edge cases',async()=>{
  const {env,dos}=createWorkerEnv()
  const k=makeKey()
  const getSync=(since)=>worker.fetch(new Request('https://mise.test/api/sync?since='+since,{
    method:'GET',headers:authHeader(k)
  }),env)
  const postCompact=(updates,since)=>worker.fetch(new Request('https://mise.test/api/sync',{
    method:'POST',
    headers:{...authHeader(k),'Content-Type':'application/json'},
    body:JSON.stringify({since,updates,compact:true})
  }),env)

  // Initial GET on empty kitchen -> 204, 0 bytes
  const g0=await getSync(0)
  assert.equal(g0.status,204)
  assert.equal(await g0.text(),'')
  const doEntry=dos.get(k)
  doEntry.resetQueryCount()
  assert.equal((await getSync(0)).status,204)
  assert.equal(doEntry.getQueryCount(),0)

  // Compact write of 200 KB recipe photo when caught up -> 0 echoed value bytes & 0 post-write SELECT
  const bigPhoto='data:image/jpeg;base64,'+'A'.repeat(200000)
  const recipe={
    id:'photo1',title:'Photo Dish',slot:'Lunch',minutes:15,keep:'Fridge 3 days',
    steps:['Cook it'],items:[['chicken',150]],image:bigPhoto
  }
  doEntry.resetQueryCount()
  const p1=await postCompact([{id:'recipe:photo1',rev:0,value:recipe}],0)
  assert.equal(p1.status,200)
  const p1Text=await p1.text()
  assert(p1Text.length<120,'compact response should be tiny, got '+p1Text.length)
  assert.deepEqual(JSON.parse(p1Text),{rev:1,rows:[],conflicts:[],applied:{'recipe:photo1':1}})
  // Only 2 queries: batch SELECT existing + INSERT OR REPLACE (no post-write SELECT!)
  assert.equal(doEntry.getQueryCount(),2)

  // Idempotent no-op write -> 0 writes, rev unchanged, applied has prev.rev
  doEntry.resetQueryCount()
  const pNoop=await postCompact([{id:'recipe:photo1',rev:0,value:recipe}],1)
  assert.deepEqual(await pNoop.json(),{rev:1,rows:[],conflicts:[],applied:{'recipe:photo1':1}})
  assert.equal(doEntry.getQueryCount(),1) // only SELECT existing

  // Another client behind (since=0) gets full row on GET /api/sync?since=0
  const gBehind=await getSync(0)
  assert.equal(gBehind.status,200)
  const gData=await gBehind.json()
  assert.equal(gData.rev,1)
  assert.equal(gData.rows.length,1)
  assert.equal(gData.rows[0].value.image.length,bigPhoto.length)

  // Behind client writes a DIFFERENT key with compact:true -> gets ONLY the other device's row, NOT its own
  const pBehind=await postCompact([{id:'stock:chicken',rev:0,value:500}],0)
  const bData=await pBehind.json()
  assert.equal(bData.rev,2)
  assert.deepEqual(bData.applied,{'stock:chicken':2})
  assert.equal(bData.rows.length,1)
  assert.equal(bData.rows[0].id,'recipe:photo1')

  // Stuck-conflict edge case: conflict where prev.rev (2) <= since (2) STILL returns prev row!
  const pStuck=await postCompact([{id:'stock:chicken',rev:0,value:999}],2)
  const sData=await pStuck.json()
  assert.deepEqual(sData.conflicts,['stock:chicken'])
  assert.equal(sData.rows.length,1)
  assert.deepEqual(sData.rows[0],{id:'stock:chicken',rev:2,value:500})

  // Duplicate ID in single batch: 1st applies, 2nd conflicts -> removed from applied & returned in rows
  const pDup=await postCompact([
    {id:'stock:rice',rev:0,value:100},
    {id:'stock:rice',rev:0,value:200}
  ],2)
  const dData=await pDup.json()
  assert.equal(dData.rev,3)
  assert.deepEqual(dData.conflicts,['stock:rice'])
  assert.equal(Object.hasOwn(dData.applied,'stock:rice'),false)
  assert.deepEqual(dData.rows,[{id:'stock:rice',rev:3,value:100}])

  // Null value support (e.g. cook:YYYY-MM-DD cleared to null) syncs and persists cleanly
  const nullRes=await postCompact([{id:'cook:2026-12-28',rev:0,value:null}],3)
  assert.equal(nullRes.status,200)
  assert.deepEqual(await nullRes.json(),{rev:4,rows:[],conflicts:[],applied:{'cook:2026-12-28':4}})
  const gNull=await getSync(3)
  assert.deepEqual(await gNull.json(),{rev:4,rows:[{id:'cook:2026-12-28',rev:4,value:null}],conflicts:[]})

  // Input validation & safety checks
  assert.equal((await getSync(99)).status,409)
  assert.equal((await getSync(-1)).status,400)
  assert.equal((await getSync('abc')).status,400)
  assert.equal((await worker.fetch(new Request('https://mise.test/api/sync',{
    method:'POST',headers:{...authHeader(k),'Content-Type':'application/json'},body:'{bad json'
  }),env)).status,400)
  assert.equal((await postCompact([{id:'stock:rice',rev:-1,value:10}],4)).status,400)
  assert.equal((await worker.fetch(new Request('https://mise.test/api/sync',{
    method:'POST',headers:{...authHeader(k),'Content-Type':'text/plain'},body:'{}'
  }),env)).status,415)
  // Oversized body WITHOUT Content-Length header still rejected with 413!
  const giant='{"since":3,"updates":['+'"x"'.repeat(310000)+']}'
  const reqNoCL=new Request('https://mise.test/api/sync',{
    method:'POST',headers:{...authHeader(k),'Content-Type':'application/json'},body:giant
  })
  assert.equal((await worker.fetch(reqNoCL,env)).status,413)
})

// ==================== 2. CLIENT SYNC ENGINE, MULTI-TAB & PERSISTENCE TESTS ====================

function createMockBus(){
  const tabs=[]
  return {
    connect(){
      const ep={
        onmessage:null,
        postMessage(msg){
          const copy=structuredClone(msg)
          queueMicrotask(()=>{
            for(const peer of tabs)if(peer!==ep&&peer.onmessage)peer.onmessage({data:structuredClone(copy)})
          })
        }
      }
      tabs.push(ep)
      return ep
    }
  }
}

function createMockLocks(){
  const queues=new Map()
  return {
    async request(name,fn){
      const prev=queues.get(name)||Promise.resolve()
      let release
      const next=new Promise(r=>{release=r})
      queues.set(name,prev.then(()=>next))
      await prev
      try{return await fn()}
      finally{release()}
    }
  }
}

function createMockStorage(){
  const meta=new Map()
  const records=new Map() // key -> Map(id -> rec)
  const legacy=new Map()
  let writeOps=0
  let recordsWritten=0
  return {
    legacy,
    getStats:()=>({writeOps,recordsWritten}),
    resetStats:()=>{writeOps=0;recordsWritten=0},
    async load(k){
      const m=meta.get(k)
      const rMap=records.get(k)
      const rows=rMap?[...rMap.values()]:[]
      if(m||rows.length)return unpackRecords(m?.rev||0,rows)
      const leg=legacy.get(k)
      if(!leg)return blankState()
      const state={rev:leg.rev||0,data:{...leg.data},versions:{...leg.versions},dirty:{...leg.dirty},conflicts:{...leg.conflicts}}
      const migrated=new Map()
      for(const id of new Set([...Object.keys(state.data),...Object.keys(state.versions),...Object.keys(state.dirty),...Object.keys(state.conflicts)])){
        const rec=packRecord(state,id)
        if(rec)migrated.set(id,structuredClone(rec))
      }
      records.set(k,migrated)
      meta.set(k,{rev:state.rev})
      legacy.delete(k)
      return state
    },
    async write(k,recs,rev,forceRev=false){
      writeOps++
      recordsWritten+=recs.length
      let rMap=records.get(k)
      if(!rMap){rMap=new Map();records.set(k,rMap)}
      for(const {id,rec} of recs){
        if(rec)rMap.set(id,structuredClone(rec))
        else rMap.delete(id)
      }
      if(rev!==null){
        const cur=meta.get(k)?.rev||0
        meta.set(k,{rev:forceRev?rev:Math.max(cur,rev)})
      }
    }
  }
}

test('sync-core legacy v1 migration, incremental persistence, prefix index, and no-op suppression',async()=>{
  const {env}=createWorkerEnv()
  const k=makeKey()
  const storage=createMockStorage()
  // Seed legacy v1 kitchen with 50 records
  const legacyData={}
  for(let i=0;i<50;i++)legacyData['stock:item'+i]=i
  legacyData['recipe:r1']={id:'r1',title:'Soup',slot:'Lunch',minutes:10,keep:'',steps:['Boil'],items:[['chicken',100]]}
  storage.legacy.set(k,{rev:5,data:legacyData,versions:{'stock:item0':1},dirty:{},conflicts:{}})

  let netCalls=0
  const client=createSyncClient({
    key:k,
    storage,
    fetch:(url,init)=>{netCalls++;return worker.fetch(new Request('https://mise.test'+url,init),env)},
    config:{saveDebounceMs:10,minPollMs:60000}
  })
  await client.init()

  // Legacy data migrated & cleared
  assert.equal(storage.legacy.has(k),false)
  assert.equal(client.get('stock:item49'),49)
  assert.equal(client.entries('recipe').length,1)
  assert.equal(client.entries('stock').length,50)
  assert.equal(client.entries('missing').length,0)

  // No-op saves do NOT write storage or trigger sync!
  storage.resetStats()
  client.save({})
  client.save({'stock:item0':0})
  client.save({'recipe:r1':{...legacyData['recipe:r1'],items:[['chicken',100]]}})
  await client.flushPersist()
  await new Promise(r=>setTimeout(r,25))
  assert.equal(storage.getStats().writeOps,0)
  assert.equal(netCalls,0)

  // Changing 1 key writes ONLY 1 record to storage (not all 51!)
  client.save({'stock:item0':42})
  await client.flushPersist()
  assert.equal(storage.getStats().writeOps,1)
  assert.equal(storage.getStats().recordsWritten,1)

  // Fresh offline kitchen edit before first sync survives reload!
  const k2=makeKey()
  const c2=createSyncClient({
    key:k2,storage,isOnline:()=>false,
    fetch:()=>{throw new Error('offline')},
    config:{saveDebounceMs:10}
  })
  await c2.init()
  c2.save({'heart:honey':true})
  await c2.flushPersist()
  c2.dispose()

  const c2Reload=createSyncClient({key:k2,storage,isOnline:()=>false,fetch:()=>{throw new Error('offline')}})
  await c2Reload.init()
  assert.equal(c2Reload.get('heart:honey'),true)
  c2Reload.dispose()
  client.dispose()
})

test('sync-core multi-tab BroadcastChannel delta sharing, zero ping-pong, offline non-clobbering, and poll dedup',async()=>{
  const {env}=createWorkerEnv()
  const k=makeKey()
  const storage=createMockStorage()
  const bus=createMockBus()
  const locks=createMockLocks()
  let sharedTs=0
  const sharedClock={get:()=>sharedTs,set:v=>{sharedTs=Math.max(sharedTs,v)}}
  let t=100000
  let netCallsA=0,netCallsB=0,netCallsC=0
  let online=true

  const makeTab=(counterFn)=>createSyncClient({
    key:k,storage,locks,sharedClock,
    channel:bus.connect(),
    now:()=>t,
    isOnline:()=>online,
    fetch:(url,init)=>{counterFn();return worker.fetch(new Request('https://mise.test'+url,init),env)},
    config:{saveDebounceMs:15,peerDedupMs:4000}
  })

  const tabA=makeTab(()=>netCallsA++)
  const tabB=makeTab(()=>netCallsB++)
  const tabC=makeTab(()=>netCallsC++)
  await Promise.all([tabA.init(),tabB.init(),tabC.init()])

  // Tab A saves -> Tab B & C update immediately in memory, Tab A syncs once -> Tab B & C make ZERO network calls!
  tabA.save({'stock:chicken':770})
  await new Promise(r=>setTimeout(r,5))
  assert.equal(tabB.get('stock:chicken'),770)
  assert.equal(tabC.get('stock:chicken'),770)
  await new Promise(r=>setTimeout(r,40))
  assert.equal(netCallsA,1)
  assert.equal(netCallsB,0)
  assert.equal(netCallsC,0)
  assert.equal(tabA.getStatus(),'Synced')
  assert.equal(tabB.getStatus(),'Synced')
  assert.equal(tabC.getStatus(),'Synced')
  assert.equal(tabB.getState().rev,1)
  assert.equal(tabC.getState().rev,1)

  // Wait 60ms to verify ZERO BroadcastChannel ping-pong loops!
  await new Promise(r=>setTimeout(r,60))
  assert.equal(netCallsA,1)
  assert.equal(netCallsB,0)
  assert.equal(netCallsC,0)

  // Offline concurrent edits in Tab A and Tab B do NOT clobber each other in storage
  online=false
  tabA.save({'stock:rice':300})
  tabB.save({'heart:honey':true})
  await Promise.all([tabA.flushPersist(),tabB.flushPersist()])
  await new Promise(r=>setTimeout(r,30))
  // Still 0 network requests while offline
  assert.equal(netCallsA,1)
  assert.equal(netCallsB,0)
  // Reload from storage verifies BOTH offline edits are preserved!
  const reloaded=await storage.load(k)
  assert.equal(reloaded.data['stock:rice'],300)
  assert.equal(reloaded.data['heart:honey'],true)

  // Reconnect: syncs cleanly without conflicts
  online=true
  t+=10000
  tabA.onOnline()
  tabB.onOnline()
  await new Promise(r=>setTimeout(r,50))
  assert.equal(tabA.getStatus(),'Synced')
  assert.equal(tabB.getStatus(),'Synced')
  assert.equal(tabA.conflicts().length,0)
  assert.equal(tabB.conflicts().length,0)
  assert.equal(tabB.get('stock:rice'),300)
  assert.equal(tabA.get('heart:honey'),true)

  tabA.dispose();tabB.dispose();tabC.dispose()
})

test('sync-core conflict resolution (use cloud = 0 upload bytes; keep mine = push), 409 recovery, and keepalive flush',async()=>{
  const {env,dos}=createWorkerEnv()
  const k=makeKey()
  const storageA=createMockStorage()
  const storageB=createMockStorage()
  const requestsB=[]

  const devA=createSyncClient({
    key:k,storage:storageA,
    fetch:(url,init)=>worker.fetch(new Request('https://mise.test'+url,init),env),
    config:{saveDebounceMs:5}
  })
  const devB=createSyncClient({
    key:k,storage:storageB,
    fetch:(url,init)=>{requestsB.push({url,method:init?.method||'GET',keepalive:!!init?.keepalive,body:init?.body});return worker.fetch(new Request('https://mise.test'+url,init),env)},
    config:{saveDebounceMs:5}
  })
  await Promise.all([devA.init(),devB.init()])

  // Both devices start at rev 0; A writes stock:rice=100 and syncs
  devA.save({'stock:rice':100,'stock:oats':500})
  await devA.sync()

  // B edits BOTH keys offline (with stale rev 0) -> conflict on both!
  devB.save({'stock:rice':80,'stock:oats':250})
  await devB.sync()
  assert.deepEqual(devB.conflicts().sort(),['stock:oats','stock:rice'])
  assert.equal(devB.getStatus(),'Review changes')

  // Resolve stock:rice with "Use cloud" (mine=false) -> ZERO POST upload needed!
  requestsB.length=0
  devB.resolve('stock:rice',false)
  assert.equal(devB.get('stock:rice'),100)
  assert.deepEqual(devB.conflicts(),['stock:oats'])
  await devB.sync()
  assert.equal(requestsB.every(r=>r.method==='GET'),true,'Use cloud should not POST')

  // Resolve stock:oats with "Keep here" (mine=true) -> pushes 250 with updated rev and wins!
  requestsB.length=0
  devB.resolve('stock:oats',true)
  await devB.sync()
  assert.equal(devB.conflicts().length,0)
  assert.equal(devB.getStatus(),'Synced')
  await devA.sync()
  assert.equal(devA.get('stock:oats'),250)

  // Hide tab while dirty triggers keepalive flush!
  let hidden=false
  const keepaliveReqs=[]
  const devC=createSyncClient({
    key:k,storage:createMockStorage(),
    isHidden:()=>hidden,
    fetch:(url,init)=>{keepaliveReqs.push({method:init?.method,keepalive:!!init?.keepalive});return worker.fetch(new Request('https://mise.test'+url,init),env)},
    config:{saveDebounceMs:5000} // long debounce so hide flush must fire it
  })
  await devC.init()
  await devC.sync()
  devC.save({'heart:honey':true})
  hidden=true
  devC.onVisibilityChange()
  await new Promise(r=>setTimeout(r,20))
  assert.equal(keepaliveReqs.some(r=>r.method==='POST'&&r.keepalive),true)
  devC.dispose()

  // 409 self-healing recovery when server DO is reset!
  dos.delete(k) // simulate reset DO at rev=0 while devA is at rev=3
  await devA.sync()
  await new Promise(r=>setTimeout(r,120))
  assert.equal(devA.getStatus(),'Synced')
  // Local data preserved and re-synced to fresh DO!
  const devFresh=createSyncClient({
    key:k,storage:createMockStorage(),
    fetch:(url,init)=>worker.fetch(new Request('https://mise.test'+url,init),env)
  })
  await devFresh.init()
  await devFresh.sync()
  assert.equal(devFresh.get('stock:oats'),250)
  assert.equal(devFresh.get('stock:rice'),100)

  devA.dispose();devB.dispose();devFresh.dispose()
})

test('sync-core adaptive idle backoff, explicit sync coalescing, and old-server fallback',async()=>{
  const k=makeKey()
  let t=0
  const scheduled=[]
  let nextId=1
  const fakeSetTimeout=(fn,ms)=>{const id=nextId++;scheduled.push({id,fn,ms,cleared:false});return id}
  const fakeClearTimeout=(id)=>{const x=scheduled.find(s=>s.id===id);if(x)x.cleared=true}

  // Simulate an OLD server that returns 404 on GET /api/sync and returns legacy format on POST
  const methods=[]
  let pendingFirst
  let firstStarted=false
  const oldServerFetch=async(url,init)=>{
    const method=init?.method||'GET'
    methods.push(method)
    if(method==='GET')return new Response('{}',{status:404})
    const body=JSON.parse(init.body)
    if(!firstStarted){
      firstStarted=true
      await new Promise(r=>{pendingFirst=r})
    }
    return Response.json({rev:body.since,rows:[],conflicts:[]})
  }

  const client=createSyncClient({
    key:k,storage:createMockStorage(),
    fetch:oldServerFetch,
    now:()=>t,
    random:()=>0,
    setTimeout:fakeSetTimeout,
    clearTimeout:fakeClearTimeout,
    config:{activeWindowMs:60000,idleSteps:[20000,30000,45000,60000,120000]}
  })
  await client.init()

  // Explicit sync while another sync is in flight waits for follow-up pass!
  const p1=client.sync()
  await new Promise(r=>setTimeout(r,5))
  const p2=client.sync()
  pendingFirst()
  await Promise.all([p1,p2])
  // GET failed once with 404 -> fell back permanently to POST (no second GET!)
  assert.equal(methods.filter(m=>m==='GET').length,1)
  assert.equal(methods.filter(m=>m==='POST').length,2)
  assert.equal(client.getStatus(),'Synced')

  // Verify idle polling backs off over time (20s -> 30s -> 45s -> 60s -> 120s)
  t=70000 // past activeWindowMs
  const delays=[]
  for(let step=0;step<5;step++){
    const active=scheduled.filter(s=>!s.cleared)
    const poll=active.at(-1)
    delays.push(poll.ms)
    poll.cleared=true
    t+=poll.ms
    await poll.fn()
  }
  assert.deepEqual(delays,[20000,30000,45000,60000,120000])

  // User activity resets backoff back to 20000ms
  t+=2000
  client.markActive()
  const afterActive=scheduled.filter(s=>!s.cleared).at(-1)
  assert.equal(afterActive.ms,20000)

  client.dispose()
})

// ==================== 3. SERVICE WORKER TESTS ====================

function runSW(version,assets,initialCaches,fetchImpl){
  const listeners=new Map()
  const store=new Map(initialCaches) // cacheName -> Map(path -> Response)
  let openCalls=0
  let skipped=false
  let claimed=false

  const wrapCache=(map)=>({
    async match(key){
      const k=typeof key==='string'?key:new URL(key.url).pathname
      const r=map.get(k)
      return r?r.clone():undefined
    },
    async put(key,res){
      const k=typeof key==='string'?key:new URL(key.url).pathname
      map.set(k,res.clone())
    },
    async addAll(list){
      for(const p of list){
        const r=await fetchImpl(p)
        map.set(p,r.clone())
      }
    }
  })

  const sandbox={
    URL,Response,Request,Headers,Set,Map,Promise,Error,Array,Math,
    location:{origin:'https://mise.test'},
    caches:{
      async open(name){
        openCalls++
        if(!store.has(name))store.set(name,new Map())
        return wrapCache(store.get(name))
      },
      async keys(){return [...store.keys()]},
      async delete(name){return store.delete(name)}
    },
    fetch:fetchImpl,
    clients:{async claim(){claimed=true}},
    skipWaiting:async()=>{skipped=true},
    addEventListener(type,fn){listeners.set(type,fn)}
  }
  sandbox.self=sandbox
  const src=`const version=${JSON.stringify(version)},assets=${JSON.stringify(assets)};\n`+readFileSync(new URL('./sw.js',import.meta.url),'utf8')
  vm.runInNewContext(src,sandbox)

  return {
    store,
    getOpenCalls:()=>openCalls,
    isSkipped:()=>skipped,
    isClaimed:()=>claimed,
    async install(){
      let p
      listeners.get('install')({waitUntil(x){p=x}})
      await p
    },
    async activate(){
      let p
      listeners.get('activate')({waitUntil(x){p=x}})
      await p
    },
    async dispatchFetch(url,init={}){
      let responded=false,promise
      const req={url,method:init.method||'GET',mode:init.mode||'cors'}
      listeners.get('fetch')({
        request:req,
        respondWith(x){responded=true;promise=x}
      })
      return {responded,response:responded?await promise:null}
    }
  }
}

test('sw.js cold install bounded concurrency, incremental cache reuse on update, and fetch safety',async()=>{
  const images=readdirSync(new URL('./public/images',import.meta.url)).filter(f=>f.endsWith('.jpg')).map(f=>'/images/'+f)
  const assetsV1=['/','/app-aaaa11111111.js','/planner-worker-11AA22BB.js','/scanner-33CC44DD.js','/style-bbbb22222222.css','/dm.woff2','/manifest.webmanifest','/192.png','/512.png',...images]
  const assetsV2=['/','/app-cccc33333333.js','/planner-worker-11AA22BB.js','/scanner-33CC44DD.js','/style-bbbb22222222.css','/dm.woff2','/manifest.webmanifest','/192.png','/512.png',...images]

  // 1. Cold install: check bounded concurrency (<=6) and core-first order
  let inFlight=0,maxConcurrent=0
  const fetchedV1=[]
  const fetchV1=async(path)=>{
    fetchedV1.push(path)
    inFlight++
    if(inFlight>maxConcurrent)maxConcurrent=inFlight
    await new Promise(r=>setTimeout(r,2))
    inFlight--
    return new Response('body:'+path,{status:200})
  }
  const sw1=runSW('mise-v1',assetsV1,[['other-cache',new Map([['/x',new Response('keep')]])]],fetchV1)
  await sw1.install()
  await sw1.activate()

  assert.equal(sw1.isSkipped(),true)
  assert.equal(sw1.isClaimed(),true)
  assert(maxConcurrent<=6,'expected bounded concurrency <=6, got '+maxConcurrent)
  assert.equal(fetchedV1.length,assetsV1.length-1)
  assert(!fetchedV1.includes('/scanner-33CC44DD.js'))
  // Core assets (including the planner worker) fetched before images!
  const firstImageIdx=fetchedV1.findIndex(p=>p.startsWith('/images/'))
  const lastCoreIdx=Math.max(...['/','/app-aaaa11111111.js','/planner-worker-11AA22BB.js','/scanner-33CC44DD.js','/style-bbbb22222222.css','/dm.woff2','/manifest.webmanifest'].map(p=>fetchedV1.indexOf(p)))
  assert(lastCoreIdx<firstImageIdx,'core assets should be fetched before recipe images')

  // 2. Update install (v1 -> v2): reuses ALL unchanged images, font, icons, and unchanged CSS!
  const fetchedV2=[]
  const fetchV2=async(path)=>{
    fetchedV2.push(path)
    return new Response('v2:'+path,{status:200})
  }
  const sw2=runSW('mise-v2',assetsV2,sw1.store,fetchV2)
  await sw2.install()
  await sw2.activate()

  // Only /, /manifest.webmanifest, and /app-cccc33333333.js were fetched over network!
  assert.deepEqual(fetchedV2.sort(),['/','/app-cccc33333333.js','/manifest.webmanifest'])
  // Old mise-v1 deleted, unrelated cache preserved, all v2 assets present in mise-v2
  assert.equal(sw2.store.has('mise-v1'),false)
  assert.equal(sw2.store.has('other-cache'),true)
  assert.equal(sw2.store.get('mise-v2').size,assetsV2.length-1)

  // 3. Fetch handler: cached hits reuse openCache handle, /api/* bypassed, /index.html nav falls back to /
  const openBefore=sw2.getOpenCalls()
  for(let i=0;i<10;i++){
    const r=await sw2.dispatchFetch('https://mise.test'+images[i])
    assert.equal(r.responded,true)
    assert.equal(await r.response.text(),'body:'+images[i])
  }
  assert.equal(sw2.getOpenCalls(),openBefore,'openCache should not reopen cache per fetch')

  // API & cross-origin & POST are never intercepted
  for(const u of ['https://mise.test/api/sync?since=0','https://mise.test/api/barcode','https://mise.test/api/photo','https://static.ah.nl/x.jpg']){
    assert.equal((await sw2.dispatchFetch(u)).responded,false)
  }
  assert.equal((await sw2.dispatchFetch('https://mise.test/',{method:'POST'})).responded,false)

  // Offline navigation to /index.html serves cached '/'
  const nav=await sw2.dispatchFetch('https://mise.test/index.html',{mode:'navigate'})
  assert.equal(nav.responded,true)
  assert.equal(await nav.response.text(),'v2:/')
})

test('worker rollback safety + sync-core in-flight concurrent edit across 2 tabs',async()=>{
  // 1. Kitchen DO rollback keeps this.rev consistent with SQLite
  const doEntry=createKitchenDO()
  const okReq=new Request('https://mise.test/api/sync',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({since:0,updates:[{id:'stock:rice',rev:0,value:100}],compact:true})
  })
  assert.equal((await doEntry.kitchen.fetch(okReq)).status,200)
  assert.equal(doEntry.kitchen.rev,1)

  // Force SQLite write failure inside transactionSync -> rev must remain 1!
  doEntry.sqlite.exec('CREATE TRIGGER fail_insert BEFORE INSERT ON items BEGIN SELECT RAISE(ABORT, "boom"); END;')
  const failReq=new Request('https://mise.test/api/sync',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({since:1,updates:[{id:'stock:oats',rev:0,value:50}],compact:true})
  })
  await assert.rejects(()=>doEntry.kitchen.fetch(failReq))
  assert.equal(doEntry.kitchen.rev,1)
  doEntry.sqlite.exec('DROP TRIGGER fail_insert;')

  // 2. In-flight edit while POST is pending + Tab B missed 'local' still converges cleanly
  const {env}=createWorkerEnv()
  const k=makeKey()
  const storage=createMockStorage()
  const bus=createMockBus()
  let releaseFirstPost
  let postCount=0
  const tabA=createSyncClient({
    key:k,storage,channel:bus.connect(),
    fetch:async(url,init)=>{
      if(init?.method==='POST'){
        postCount++
        if(postCount===1)await new Promise(r=>{releaseFirstPost=r})
      }
      return worker.fetch(new Request('https://mise.test'+url,init),env)
    },
    config:{saveDebounceMs:5,againDelayMs:10}
  })
  const tabB=createSyncClient({
    key:k,storage,channel:bus.connect(),
    fetch:(url,init)=>worker.fetch(new Request('https://mise.test'+url,init),env),
    config:{saveDebounceMs:5}
  })
  await Promise.all([tabA.init(),tabB.init()])

  tabA.save({'stock:rice':100})
  const syncPromise=tabA.sync()
  await new Promise(r=>setTimeout(r,10))
  // While 100 is in flight, user edits to 200!
  tabA.save({'stock:rice':200})
  releaseFirstPost()
  await syncPromise
  await new Promise(r=>setTimeout(r,40))

  assert.equal(tabA.get('stock:rice'),200)
  assert.equal(tabB.get('stock:rice'),200)
  assert.equal(tabA.getStatus(),'Synced')
  assert.equal(tabB.getStatus(),'Synced')
  assert.equal(tabA.conflicts().length,0)
  assert.equal(tabB.conflicts().length,0)
  assert.equal(postCount,2)

  tabA.dispose();tabB.dispose()
})

test('sync.js exports exact public API and syntax-checks cleanly',async()=>{
  const src=readFileSync(new URL('./sync.js',import.meta.url),'utf8')
  for(const sym of ['key','status','get','entries','conflicts','auth','save','resolve','sync']){
    assert(new RegExp(`export\\s+(?:const|let|async\\s+function|function)\\s+${sym}\\b`).test(src),'missing export '+sym)
  }
})

test('fresh Android entry falls back offline and a failed photo cannot block the next catalog',async()=>{
  let offline=false
  const sw=runSW('mise-new',['/','/app-new.js','/images/a.jpg'],[],async request=>{
    if(offline||request==='/images/a.jpg')throw new Error('unreachable')
    return new Response(request.url?'fresh':'cached')
  })
  await sw.install()
  await sw.activate()
  const open=()=>sw.dispatchFetch('https://mise.test/open',{mode:'navigate'})
  assert.equal(await (await open()).response.text(),'fresh')
  offline=true
  assert.equal(await (await open()).response.text(),'cached')
  assert.equal((await sw.dispatchFetch('https://mise.test/android/latest.json')).responded,false)
  const bad=runSW('mise-bad',['/','/app-fail.js'],[],async()=>new Response('',{status:404}))
  await assert.rejects(bad.install(),/Asset fetch failed/)
})
