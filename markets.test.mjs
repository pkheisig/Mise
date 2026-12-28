import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,statSync} from 'node:fs'
import {stores,storeFile,storeSearch,unpack,productLink,sameListing} from './markets.js'
import {validRecord} from './validate.js'
import {basketLines,cartDraft} from './basket.js'
import {execute} from './kitchen-tools.js'

const rows=[
 ['Müller Milch',-500,1.25,'2026-03-01','12345678','',[53,3.8,4,2,null,4,1,0.2],'500 ml'],
 ['Milch klein',-200,1,'2026-04-04','12345679','',[],'200 ml',true],
 ['Milch Natur',-250,null,'','12345670','',[],'250 ml'],
]
test('catalog search keeps unknown prices last and keeps pack and unit costs distinct',()=>{
 assert.deepEqual(storeSearch(rows,'MILCH muller'),[0])
 assert.deepEqual(storeSearch(rows,'12345670'),[2])
 assert.deepEqual(storeSearch(rows,'milch','priced','price'),[1,0])
 assert.deepEqual(storeSearch(rows,'','all','unit'),[0,1,2])
 assert.deepEqual(storeSearch(rows,'','complete'),[0])
 assert.equal(unpack('de-rewe',rows[2]).price,null)
 assert.equal(unpack('de-rewe',rows[1]).discount,true)
 assert.equal(unpack('de-rewe',rows[0]).n.fiber,undefined)
 assert.equal(unpack('de-rewe',rows[0]).n.salt,0.2)
 assert.throws(()=>storeFile('__proto__'))
 assert.throws(()=>storeFile('../data'))
})
test('same barcode at two chains stays separate on sync, edits and basket transfer',()=>{
 const p={...unpack('de-rewe',rows[0]),id:'milk'}
 const other={...p,retailer:'de-edeka'}
 assert.equal(sameListing(p,other),false)
 assert.equal(sameListing(p,{...p,price:8}),true)
 assert(validRecord({id:'product:milk',value:p}))
 assert(!validRecord({id:'product:milk',value:{...p,url:'https://www.ah.nl/producten/product/wi123'}}))
 const change=execute('save_product',{id:'milk',price:2},{'product:milk':p}).changes['product:milk']
 assert.equal(change.retailer,p.retailer)
 assert.equal(change.observed,'')
 const ah=unpack('nl-ah',['Melk',-500,2,'2026-04-03','','wi123/melk',[],'500 ml'])
 const lines=basketLines({lines:[{p,packs:2},{p:{...ah,id:'ahmilk'},packs:1}],products:{}})
 assert.deepEqual(cartDraft(lines).map(x=>x.sku),['wi123'])
})
test('shipped stores have valid links, units, prices and listing counts',()=>{
 for(const id of ['nl-jumbo','nl-ah','nl-aldi','nl-lidl','de-rewe','de-edeka','de-penny','de-aldi','de-lidl'])assert(stores[id].priced>0)
 for(const [id,meta] of Object.entries(stores)){
  const file='catalog/data/'+id+'.json'
  assert(statSync(file).size<25*1024*1024)
  const data=JSON.parse(readFileSync(file))
  assert.equal(data.length,meta.count)
  assert.equal(data.filter(r=>r[2]!=null).length,meta.priced)
  for(const row of data){
   const p=unpack(id,row)
   assert(p.name&&productLink(p).startsWith('https://'),id+' '+p.listing)
   assert(p.price===null||p.price>0&&/^\d{4}-\d\d-\d\d$/.test(p.observed))
   assert(p.size===null||p.size>0)
   if(p.url)assert.equal(id,'nl-ah')
   if(id==='nl-ah'&&p.listing)assert(p.url)
  }
 }
})
