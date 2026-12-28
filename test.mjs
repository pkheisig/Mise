import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync} from 'node:fs'
import {totals,starter,budget,combine,week} from './model.js'
import {itemPath,nutrients} from './ah.js'
import p from './public/products.json' with {type:'json'}
import a from './public/alternatives.json' with {type:'json'}
import r from './public/recipes.json' with {type:'json'}
import m from './public/micros.json' with {type:'json'}
const map=l=>Object.fromEntries(l.map(x=>[x.id,x]))
const P=map([...p,...a]),R=map(r)
test('unique, complete ingredients, photos and SKU links',()=>{
 assert.equal(Object.keys(P).length,p.length+a.length)
 assert.equal(new Set(Object.values(P).map(x=>itemPath(x.url).split('/')[3])).size,p.length+a.length)
 for(const x of Object.values(P)){
  assert(x.size>0&&x.price>0&&['g','ml'].includes(x.unit),x.name)
  for(const k of ['protein','kcal','fat','carbs'])assert(Number.isFinite(x.n[k]),x.name+k)
 }
 for(const x of r){
  assert(existsSync('public/images/'+(x.image||x.id+'.jpg')))
  for(const [id,q] of x.items)assert(P[id]&&q>0)
  assert(x.steps.length)
 }
})
test('pack pooling, leftovers, stock, price and nutrition',()=>{
 const t=totals([['chicken',330],['chicken',440]],P,m)
 assert.equal(t.checkout,14.97);assert.equal(t.lines[0].packs,3)
 assert.equal(t.lines[0].left,280);assert.equal(t.n.protein,154)
 const u=totals([['chicken',800]],P,m,{chicken:50})
 assert.equal(u.checkout,14.97);assert.equal(u.lines[0].left,300)
 assert.equal(totals([['chicken',1]],P,m,{chicken:100}).checkout,0)
})
test('missing micronutrients stay unknown',()=>{
 const t=totals([['bang',10]],P,m);assert.equal(t.n.vitC,undefined);assert.equal(t.missing.vitC.length,1)
})
test('weekly menu estimates and budget',()=>{
 for(const fn of [starter,budget]){
 const meals=Array.from({length:7},(_,i)=>fn(i)).flat()
 const t=totals(combine(meals,R),P,m)
 console.log(fn.name,t.cost,t.checkout,t.n.kcal/7,t.n.protein/7)
 assert(t.n.protein>=1050);assert(t.n.kcal/7>2800&&t.n.kcal/7<3200)
 assert.equal(t.lines.find(l=>l.p.id==='chicken').packs,fn===budget?6:7)
 if(fn===budget)assert(t.checkout<=100)
 }
})
test('calendar boundary and AH parser',()=>{
 assert.equal(week('2027-01-03')[0],'2026-12-28')
 assert.equal(itemPath('https://unrelated.com/producten/product/wi123/foo'),undefined)
 assert.deepEqual(nutrients([['Energie','600 kJ (140 kcal)'],['Eiwitten','11,3 g'],['waarvan onverzadigd','5 g']]),{kcal:140,protein:11.3})
})

import {validRecord} from './validate.js'
test('accept editable recipes and products, reject malformed changes',()=>{
 for(const item of r)assert(validRecord({id:'recipe:'+item.id,value:item}),item.title)
 for(const x of Object.values(P))assert(validRecord({id:'product:'+x.id,value:x}),x.id)
 assert(!validRecord({id:'stock:rice',value:-1}))
 assert(!validRecord({id:'plan:2026-12-28',value:[{id:'raw<',qty:1}]}))
})
test('fibre is counted once, including fallback, duplicate definitions and partial amounts',()=>{
 const t=totals([['rice',100],['broccoli',100],['bang',10]],P,{...m,fields:{...m.fields,fiber:['Fibre','g']}})
 assert.equal(t.n.fiber,4.4)
 assert.deepEqual(t.missing.fiber,[P.bang.name])
})

import {batchCapacity,remainingMeals} from './model.js'
import {basketEstimate,basketLines} from './basket.js'

test('batch shortcuts use the limiting ingredient, unallocated weekly stock and whole packs',()=>{
 const bowl=[['a',50],['b',30],['a',50]]
 const a={id:'a',size:300,needed:100,target:1,current:0}
 const b={id:'b',size:100,needed:30,target:1,current:0}
 assert.equal(batchCapacity(bowl,[a,b],{},1),3)
 assert.equal(batchCapacity(bowl,[{...a,needed:200},b],{},1),2)
 assert.equal(batchCapacity(bowl,[a,{...b,target:0}],{b:30},1),1)
 assert.equal(batchCapacity(bowl,[{...a,current:2},{...b,target:2}],{},1),6)
 assert.equal(batchCapacity(bowl,[{...a,target:0},b],{},1,id=>id==='a'?1:0),3)
 assert.equal(batchCapacity(bowl,[a,{...b,target:0}],{},1),0)
 assert.equal(batchCapacity(bowl,[a,b,{id:'oil',target:0}],{},1),3)
})
test('basket summary counts only outstanding packs and separates manual purchases',()=>{
 const lines=totals([['chicken',700],['oil',5]],P,m).lines
 const estimate=basketEstimate(basketLines({lines,products:P,overrides:{oil:0},cart:[{sku:'wi531832',quantity:1}]}))
 assert.deepEqual(estimate,{packs:1,total:4.99,manual:0,transfer:4.99})
 assert.deepEqual(basketEstimate([{delta:2,extra:4.1},{delta:1,sku:'wi1',extra:1.99}]),{packs:3,total:6.09,manual:4.1,transfer:1.99})
})
test('diary deductions consume partial portions once and retain old snapshots',()=>{
 const plan=[{id:'honey',qty:1},{id:'honey',qty:2},{id:'udon',qty:1}]
 const log=[{unit:'portions',recipeId:'honey',title:'old title',qty:1.25},{unit:'portions',title:R.udon.title,qty:1},{unit:'g',title:R.honey.title,qty:50}]
 assert.deepEqual(remainingMeals(plan,log,R),[{id:'honey',qty:1.75}])
 assert.deepEqual(remainingMeals(plan,[...log,{recipeId:'honey',unit:'portions',qty:2}],R),[])
})
