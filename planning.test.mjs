import assert from 'node:assert/strict'
import test from 'node:test'
import {execute} from './kitchen-tools.js'
import {matchMeals,planSupply,unusedPacks} from './planning.js'
import {validRecord} from './validate.js'

const week='2027-01-11',next='2027-01-18'
const preset=execute('set_week_plan',{week,preset:'budget'},{'start:week':week}).changes
const db={...preset,'start:week':week}
function update(records,name,args){
 return {...records,...execute(name,args,records).changes}
}
test('saved menus reprice at the destination and preserve separate extras and pantry',()=>{
 let records=update(db,'manage_menu',{action:'save',id:'regular',week,name:'Regular'})
 const pantry='pantry:'+next,cart='cart:'+next
 records[pantry]={chicken:350}
 records[cart]={apple:2,chicken:1}
 const list=execute('list_menus',{week:next},records).result.menus
 assert.equal(list.length,1)
 assert.equal(list[0].checkout,94.76)
 const applied=execute('set_week_plan',{menuId:'regular',week:next},records)
 assert.equal(applied.result.weeklyCheckout,94.76)
 assert.deepEqual(applied.changes[cart],{apple:2})
 assert(!Object.hasOwn(applied.changes,pantry))
 assert.deepEqual(applied.changes['plan:'+next],db['plan:'+week])
 assert.throws(()=>execute('manage_menu',{action:'save',id:'dup',week,name:'regular'},records),/already used/)
 assert.throws(()=>execute('manage_menu',{action:'update',id:'regular',week:next},records),/No meals/)
})
test('menu round-trip preserves blank days and fractions, blocks missing dishes and supports deletion',()=>{
 let records={...db,['plan:'+next]:[{id:'honey',qty:.75}]}
 const id='short'
 records=update(records,'manage_menu',{action:'save',id,week:next,name:' Weekend '})
 records=update(records,'manage_menu',{action:'rename',id,name:'Sunday'})
 const menu=records['menu:short']
 assert.equal(menu.name,'Sunday')
 assert.deepEqual(menu.days,[[{id:'honey',qty:.75}],[],[],[],[],[],[]])
 assert(!validRecord({id:'menu:short',value:{...menu,days:menu.days.slice(0,6)}}))
 assert(!validRecord({id:'menu:short',value:{...menu,name:' '}}))
 const broken=structuredClone(records)
 broken['menu:short'].days[0][0].id='missing'
 assert.throws(()=>execute('set_week_plan',{menuId:id,week},broken),/Missing recipe/)
 records=update(records,'manage_menu',{action:'delete',id})
 assert.equal(execute('list_menus',{},records).result.total,0)
 assert.throws(()=>execute('set_week_plan',{menuId:id,week},records),/Menu missing/)
})
test('basket matching reserves all meals, recalculates for portions and uses exact pack sizes',()=>{
 const match=qty=>execute('suggest_meals',{date:week,qty,ingredient:'banana'},db).result.suggestions
 const first=match(1)[0]
 assert.equal(first.title,'Peanut Banana Toast')
 assert.equal(first.delta,0)
 assert.equal(first.basket,99.75)
 assert.equal(match(1).find(x=>x.id==='banana-oats').delta,2.49)
 const second=match(2)[0]
 assert.equal(second.id,'banana-oats')
 assert.deepEqual(second.added,[{id:'oats',packs:1},{id:'peanutbutter',packs:1}])
 assert.equal(second.delta,3.94)
 assert.equal(second.basket,103.69)
})
test('selected quantities and AH cart overlap, exclusions do not create stock',()=>{
 const a={id:'a',price:2,size:250,url:'https://www.ah.nl/producten/product/wi123/test'}
 const b={id:'b',price:1,size:20,generic:'pork'}
 const options={products:{a,b},stock:{a:25},needed:[['a',200]],overrides:{a:2,b:0},cart:[{sku:'wi123',quantity:1}]}
 const s=planSupply(options)
 assert.equal(s.free.a,325)
 const r={id:'r',items:[['a',150],['b',10]]}
 assert.deepEqual(s.estimate(r.items,2).short,['b'])
 assert.equal(matchMeals(s,[r],{excluded:['pork']}).length,0)
 assert.equal(matchMeals(s,[r],{ingredient:'b'}).length,0)
 assert.equal(planSupply({...options,overrides:{a:0}}).free.a,75)
 assert.equal(planSupply({...options,overrides:{a:0},cart:[]}).free.a,undefined)
 assert.equal(planSupply({...options,overrides:{},cart:[],bought:()=>1}).free.a,75)
})
test('generator prices only the surplus of new packs and honors locks and exclusions',()=>{
 const options={week,seed:19}
 const run=usePacks=>execute('generate_week',{...options,usePacks},db).result
 const base=run(false),fit=run(true)
 assert(fit.unused.total<base.unused.total)
 assert(fit.checkout<=100)
 assert(fit.dailyAverage.protein>=150)
 const locked=execute('generate_week',{...options,locks:['banana-oats'],excluded:['pork'],usePacks:true},db).result
 assert(locked.days.every(d=>d.meals.some(m=>m.id==='banana-oats')))
 assert.equal(unusedPacks([{p:{id:'a',size:100,price:10},left:10,packs:0}]).total,0)
})

test('a purchased pack still counts after crossing the next pack boundary',()=>{
 const a={id:'a',size:350,price:5,url:'https://www.ah.nl/producten/product/wi123/test'}
 for(const cart of [[],[{sku:'wi123',quantity:1}]]){
  const supply=planSupply({products:{a},stock:{},needed:[['a',300]],bought:()=>1,cart})
  assert.equal(supply.total,0)
  assert.equal(supply.free.a,50)
  const fit=supply.estimate([['a',100]],1)
  assert.deepEqual(fit.added,[{id:'a',packs:1}])
  assert.equal(fit.delta,5)
  assert.deepEqual(fit.short,[])
 }
})
test('swap credits shared packs against the original basket',()=>{
 const records={['plan:'+week]:[{id:'banana-oats',qty:1}],['pantry:'+week]:{banana:300,bread:150}}
 const match=execute('suggest_meals',{date:week,index:0},records).result.suggestions.find(s=>s.id==='new-peanut-banana-toast')
 assert.deepEqual(match.added,[])
 assert.equal(match.delta,-5.13)
 assert(match.used.some(x=>x.id==='peanutbutter'))
})
