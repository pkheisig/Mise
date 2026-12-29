import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
const root=process.env.MISE_URL||'https://mise-kitchen.pkheisig.workers.dev/'
const owner=randomBytes(32).toString('hex')
const send=async(path,key,body,method='POST',code=200)=>{
 const r=await fetch(new URL(path,root),{headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},method,body:body?JSON.stringify(body):undefined})
 assert.equal(r.status,code,path+' returned '+r.status)
 return r.status===202?null:await r.json()
}
const grant=async scope=>(await send('api/connections',owner,{scope,name:'QA '+scope})).token
const read=await grant('read'),write=await grant('write'),bridge=await grant('bridge')
const rpc=(token,method,params={})=>send('mcp',token,{jsonrpc:'2.0',id:1,method,params})
const run=async (key,name,args={},fail=false)=>{
 const res=(await rpc(key,'tools/call',{name,arguments:args})).result
 assert.equal(!!res.isError,fail,name+' '+res.content[0].text.slice(0,100))
 return fail?null:JSON.parse(res.content[0].text)
}
await send('mcp',owner,{},'POST',401)
await send('api/claim',write,{action:'claim'},'POST',403)
await send('mcp',bridge,{},'POST',403)
assert.equal((await rpc(read,'initialize',{protocolVersion:'2025-11-25'})).result.serverInfo.name,'Mise')
await send('mcp',read,{jsonrpc:'2.0',method:'notifications/initialized'},'POST',202)
const list=(await rpc(write,'tools/list')).result.tools
const limited=(await rpc(read,'tools/list')).result.tools
console.log('Tools',list.length,'Read-only',limited.length)
assert.equal(new Set(list.map(t=>t.name)).size,list.length)
assert(limited.every(t=>t.annotations.readOnlyHint))
assert(list.length>limited.length)
assert(list.some(t=>t.name==='get_shopping_list'))
assert((await run(read,'list_retailers')).result.some(x=>x.retailer==='de-rewe'))
await run(read,'search_retailer',{retailer:'../',query:''},true)
const offers=(await run(read,'search_retailer',{retailer:'nl-jumbo',query:'kipfilet',coverage:'priced',order:'unit'})).result
assert(offers.total>0)
const pack=offers.products.find(x=>x.size)
assert(pack.link.startsWith('https://www.jumbo.com/'))
assert.equal(pack.url,'')
const {name,unit,size,price,listing,retailer,observed}=pack
const preview=await run(write,'save_product',{name,unit,size,price,listing,retailer,observed,n:{kcal:130,fat:2,protein:24,carbs:4},revision:0})
assert.equal(preview.applied,false)
assert.equal(preview.result.product.retailer,'nl-jumbo')
const ranked=(await run(read,'search_recipes',{limit:1,sort:'Most iron'})).result
assert.equal(ranked.total,116)
assert(ranked.recipes[0].rankValue>0)
assert((await run(read,'get_recipe',{id:'honey',includeMicros:true})).result.nutrition)
assert((await run(read,'generate_week',{seed:1})).result.found)
assert.equal((await run(write,'rate_recipe',{revision:0,id:'honey',rating:5})).applied,false)
const args={changes:{'rating:honey':5,'cart:2026-12-28':{oil:0},'staples:always':{oil:true}},revision:0}
await run(read,'edit_records',{...args,apply:true},true)
assert.equal((await run(write,'edit_records',args)).applied,false)
assert.equal((await run(read,'kitchen_status')).revision,0)
assert.equal((await run(write,'edit_records',{...args,apply:true})).revision,3)
await run(write,'edit_records',{...args,apply:true},true)
const sync=await send('api/sync',owner,{since:0,updates:[]})
assert.equal(sync.rows.length,3)
assert.equal(sync.rows[0].value,5)
const week='2027-01-11'
const pairs=(await run(read,'suggest_meals',{date:week,pairWith:'honey',limit:3})).result
assert.equal(pairs.suggestions.length,3)
assert(pairs.suggestions.every(s=>s.id!=='honey'&&s.reason.startsWith('Share chicken')))
const shared=(await run(read,'generate_week',{week,budget:70,batchChicken:true,seed:1})).result
assert(shared.checkout<=70&&shared.chicken.rawGrams===2100&&shared.chicken.parts.length===4)
const low=(await run(read,'generate_week',{week,budget:70,seed:1})).result
assert(low.checkout<=70&&low.days.length===7)
const versions=(await run(read,'search_recipes',{query:'chicken sesame mushroom',useValue:true})).result
assert.equal(versions.recipes.find(r=>r.originalId==='new-chicken-sesame-mushroom-udon')?.cost,4.96)
assert.equal((await run(write,'set_week_plan',{revision:3,preset:'value',week})).result.weeklyCheckout,68.90)
const created=await run(write,'set_week_plan',{revision:3,preset:'budget',week,apply:true})
assert.equal((await run(read,'suggest_meals',{date:week,qty:2,ingredient:'banana'})).result.suggestions[0].delta,3.94)
const saved=await run(write,'manage_menu',{revision:created.revision,week,id:'quick',action:'save',name:'Quick',apply:true})
assert.equal((await run(read,'list_menus',{week})).result.menus[0].name,'Quick')
const copied=await run(write,'set_week_plan',{revision:saved.revision,menuId:'quick',week:'2027-01-18'})
assert.equal(copied.result.weeklyCheckout,99.75)
assert.equal(copied.applied,false)
const items=[{sku:'wi1',url:'https://www.ah.nl/producten/product/wi1/qa',current:0,target:1}]
await send('api/transfer',owner,{action:'queue',items},'POST',400)
await send('api/transfer',owner,{action:'queue',items,confirmed:true,week:'2027-01-04'})
const job=await send('api/claim',bridge,{action:'claim'})
assert.equal(job.week,'2027-01-04')
assert.deepEqual(job.items,items)
assert.deepEqual(await send('api/claim',bridge,{action:'claim'}),{})
await send('api/claim',bridge,{id:job.id,added:1})
assert.equal((await send('api/transfer',owner,{action:'status'})).state,'complete')
for(const x of (await send('api/connections',owner,null,'GET')).grants)await send('api/connections',owner,{id:x.id},'DELETE')
await send('mcp',write,{},'POST',401)
console.log('Authenticated MCP handshake, grants, previews, revision checks, sync, single-claim queue and revocation OK')
