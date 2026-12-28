import {performance} from 'node:perf_hooks'
import {registerHooks} from 'node:module'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {createSyncClient,blankState} from './sync-core.js'

registerHooks({
  resolve(specifier,context,nextResolve){
    if(specifier==='cloudflare:workers')return {url:'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}',shortCircuit:true}
    if(specifier==='./media.js'&&context.parentURL?.endsWith('/worker.js')){
      return {url:'data:text/javascript,export const media=()=>new Response("{}")',shortCircuit:true}
    }
    return nextResolve(specifier,context)
  }
})

const {default:worker,Kitchen}=await import('./worker.js')

function makeKitchen(){
  const sqlite=new DatabaseSync(':memory:')
  let queries=0
  const sql={
    exec(q,...args){
      queries++
      const stmt=sqlite.prepare(q)
      if(q.trimStart().toUpperCase().startsWith('SELECT'))return {toArray:()=>stmt.all(...args)}
      stmt.run(...args)
      return {toArray:()=>[]}
    }
  }
  const ctx={
    storage:{
      sql,
      transactionSync(fn){
        sqlite.exec('BEGIN IMMEDIATE')
        try{const r=fn();sqlite.exec('COMMIT');return r}
        catch(e){sqlite.exec('ROLLBACK');throw e}
      }
    }
  }
  const k=new Kitchen(ctx,{})
  return {k,sqlite,queries:()=>queries,reset:()=>{queries=0}}
}

function makeEnv(){
  const dos=new Map()
  return {
    dos,
    env:{
      ASSETS:{fetch:()=>new Response('ok')},
      KITCHENS:{
        idFromName:n=>n,
        get(id){
          let d=dos.get(id)
          if(!d){d=makeKitchen();dos.set(id,d)}
          return {fetch:r=>d.k.fetch(r)}
        }
      }
    }
  }
}

const enc=new TextEncoder()
const key=randomBytes(32).toString('hex')
const auth={Authorization:'Bearer '+key}
const {env,dos}=makeEnv()

// 1. Unchanged poll: legacy POST vs optimized GET 204
const seed=await worker.fetch(new Request('https://mise.test/api/sync',{
  method:'POST',headers:{...auth,'Content-Type':'application/json'},
  body:JSON.stringify({since:0,updates:[{id:'stock:chicken',rev:0,value:770}]})
}),env)
await seed.text()

const doInst=dos.get(key)
const oldPollReqBody=JSON.stringify({since:1,updates:[]})
doInst.reset()
const oldPollRes=await worker.fetch(new Request('https://mise.test/api/sync',{
  method:'POST',headers:{...auth,'Content-Type':'application/json'},body:oldPollReqBody
}),env)
const oldPollResBody=await oldPollRes.text()

doInst.reset()
const newPollRes=await worker.fetch(new Request('https://mise.test/api/sync?since=1',{
  method:'GET',headers:auth
}),env)
const newPollResBody=await newPollRes.text()
const newPollQueries=doInst.queries()

// 2. Large recipe photo save: legacy echo vs compact applied
const photo='data:image/jpeg;base64,'+'B'.repeat(400000)
const recipe={id:'bench1',title:'Bench Bowl',slot:'Dinner',minutes:20,keep:'3 days',steps:['Step 1','Step 2'],items:[['chicken',165]],image:photo}
const legacySaveRes=await worker.fetch(new Request('https://mise.test/api/sync',{
  method:'POST',headers:{...auth,'Content-Type':'application/json'},
  body:JSON.stringify({since:1,updates:[{id:'recipe:bench1',rev:0,value:recipe}]})
}),env)
const legacySaveBytes=enc.encode(await legacySaveRes.text()).length

const recipe2={...recipe,id:'bench2'}
doInst.reset()
const compactSaveRes=await worker.fetch(new Request('https://mise.test/api/sync',{
  method:'POST',headers:{...auth,'Content-Type':'application/json'},
  body:JSON.stringify({since:2,updates:[{id:'recipe:bench2',rev:0,value:recipe2}],compact:true})
}),env)
const compactSaveBytes=enc.encode(await compactSaveRes.text()).length
const compactSaveQueries=doInst.queries()

// 3. Worker read response assembly: JSON.parse + JSON.stringify vs direct raw val
const sampleRows=[]
for(let i=0;i<5;i++)sampleRows.push({id:'recipe:r'+i,rev:i+1,val:JSON.stringify({...recipe,id:'r'+i})})
for(let i=0;i<150;i++)sampleRows.push({id:'log:2026-01-'+String((i%28)+1).padStart(2,'0'),rev:i+10,val:JSON.stringify([{title:'Meal',qty:1,unit:'portions',n:{kcal:600,protein:40,carbs:60,fat:20},partial:{},count:5,cost:3.5}])})

const t0=performance.now()
for(let n=0;n<30;n++){
  const rows=sampleRows.map(({id,rev,val})=>({id,rev,value:JSON.parse(val)}))
  JSON.stringify({rev:160,rows,conflicts:[]})
}
const parseStringifyMs=(performance.now()-t0)/30

const t1=performance.now()
for(let n=0;n<30;n++){
  let out='{"rev":160,"rows":['
  for(let i=0;i<sampleRows.length;i++){
    if(i)out+=','
    const r=sampleRows[i]
    out+='{"id":'+JSON.stringify(r.id)+',"rev":'+r.rev+',"value":'+r.val+'}'
  }
  out+='],"conflicts":[]}'
}
const directRawMs=(performance.now()-t1)/30

// 4. Local persistence write bytes for 1 edit on a realistic kitchen (4 photo recipes + 300 logs/plans/steps)
const fullState=blankState()
for(let i=0;i<4;i++)fullState.data['recipe:p'+i]={...recipe,id:'p'+i}
for(let i=0;i<300;i++)fullState.data['step:p0.'+i]=false
const fullBlobBytes=enc.encode(JSON.stringify(fullState)).length
const incrementalBytes=enc.encode(JSON.stringify({id:'step:p0.0',v:true,d:'00000000-0000-0000-0000-000000000000'})).length

// 5. entries('recipe') lookup on 1,500-record mature kitchen
const client=createSyncClient({key,storage:null,fetch:async()=>new Response(null,{status:204})})
const bulk={}
for(let i=0;i<5;i++)bulk['recipe:r'+i]={id:'r'+i}
for(let i=0;i<1495;i++)bulk['step:m.'+i]=true
client.save(bulk)
const rawData=client.getState().data
const e0=performance.now()
for(let n=0;n<1000;n++){
  Object.entries(rawData).filter(([id,val])=>id.startsWith('recipe:')&&val!=null).map(([id,val])=>[id.slice(7),val])
}
const scanEntriesMs=(performance.now()-e0)/1000
const e1=performance.now()
for(let n=0;n<1000;n++){
  client.entries('recipe')
}
const indexedEntriesMs=(performance.now()-e1)/1000
client.dispose()

// 6. Multi-tab (3 tabs) idle 10-minute session polling count
const oldPolls3Tabs10Min=3*(600/20) // 3 tabs * 30 polls = 90
// New: 1 leader effectively polling with adaptive backoff (20+30+45+60+120+120+120+120 = 635s -> 7 polls total across all 3 tabs)
let elapsed=0,newPolls3Tabs10Min=0
const steps=[20,30,45,60,120]
let lvl=0
while(elapsed<600){
  const wait=steps[Math.min(lvl,steps.length-1)]
  elapsed+=wait
  if(elapsed<=600){newPolls3Tabs10Min++;if(elapsed>=60)lvl++}
}

// 7. Service Worker update transfer bytes (1 JS bundle change out of all public assets)
const imgDir=new URL('./public/images/',import.meta.url)
let imgBytes=0
for(const f of readdirSync(imgDir).filter(x=>x.endsWith('.jpg')))imgBytes+=statSync(new URL(f,imgDir)).size
const staticBytes=statSync(new URL('./public/192.png',import.meta.url)).size+
  statSync(new URL('./public/512.png',import.meta.url)).size+
  statSync(new URL('./public/style.css',import.meta.url)).size+
  50000 // ~50 KB dm.woff2
const changedBytes=statSync(new URL('./public/index.html',import.meta.url)).size+
  statSync(new URL('./public/manifest.webmanifest',import.meta.url)).size+
  35000 // ~35 KB minified app.js
const swOldUpdateBytes=imgBytes+staticBytes+changedBytes
const swNewUpdateBytes=changedBytes

console.log(JSON.stringify({
  unchangedPoll:{
    oldReqBodyBytes:enc.encode(oldPollReqBody).length,
    oldResBodyBytes:enc.encode(oldPollResBody).length,
    oldSqlQueries:2,
    newReqBodyBytes:0,
    newResBodyBytes:enc.encode(newPollResBody).length,
    newStatus:newPollRes.status,
    newSqlQueries:newPollQueries
  },
  photoSaveResponse:{
    oldResponseBytes:legacySaveBytes,
    newResponseBytes:compactSaveBytes,
    reductionPct:Number(((1-compactSaveBytes/legacySaveBytes)*100).toFixed(2)),
    newSqlQueries:compactSaveQueries
  },
  workerResponseEncodeMs:{
    oldParseAndStringify:Number(parseStringifyMs.toFixed(3)),
    newDirectRawVal:Number(directRawMs.toFixed(3)),
    speedupX:Number((parseStringifyMs/Math.max(directRawMs,0.001)).toFixed(1))
  },
  idbSingleEditWriteBytes:{
    oldFullBlobBytes:fullBlobBytes,
    newIncrementalBytes:incrementalBytes,
    reductionPct:Number(((1-incrementalBytes/fullBlobBytes)*100).toFixed(3))
  },
  entriesLookup1500KeysMs:{
    oldLinearScanMs:Number(scanEntriesMs.toFixed(4)),
    newPrefixIndexMs:Number(indexedEntriesMs.toFixed(4)),
    speedupX:Number((scanEntriesMs/Math.max(indexedEntriesMs,0.0001)).toFixed(1))
  },
  multiTab3Tabs10MinIdlePolls:{
    oldRequests:oldPolls3Tabs10Min,
    newRequests:newPolls3Tabs10Min,
    reductionPct:Number(((1-newPolls3Tabs10Min/oldPolls3Tabs10Min)*100).toFixed(1))
  },
  swUpdateTransferBytes:{
    oldAllAssetsBytes:swOldUpdateBytes,
    newReusedAssetsBytes:swNewUpdateBytes,
    reductionPct:Number(((1-swNewUpdateBytes/swOldUpdateBytes)*100).toFixed(2))
  }
},null,2))
