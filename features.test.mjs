import {test} from 'node:test'
import assert from 'node:assert/strict'
import {normalizeFood} from './media.js'
import {validRecord} from './validate.js'
import {cheapest} from './model.js'
import {cookingBoard,sharedBases} from './cook.js'
test('barcode uses per 100 values, leaves missing fields blank and scales liters',()=>{
 const item=normalizeFood({product_name:'one',product_name_nl:'een',quantity:'1,5 l',nutriments:{'energy-kcal_100g':190,proteins_100g:0,salt_serving:1}})
 assert.deepEqual(item,{name:'een',size:1500,unit:'ml',n:{kcal:190,protein:0}})
 assert.equal(normalizeFood({quantity:'2 x 50 g'}).size,null)
})
test('pack comparison includes mixed sizes and rounds up',()=>{
 const a={size:400,price:3.60},b={size:700,price:5}
 const choice=cheapest([a,b],1099.99)
 assert.equal(choice.cost,8.6)
 assert.equal(choice.picks.length,2)
 assert.equal(cheapest([a,b],0),null)
})
test('cooking combines untouched pasta steps and allocates pot once',()=>{
 const r={steps:['Cook pasta according to its packet.','Pan-fry chicken.'],items:[['pasta',100]]}
 const board=p=>cookingBoard({a:r,b:r},[['a',3],['b',2]],p)
 assert.equal(sharedBases(board({}))[0][1].length,2)
 const active=board({a:{step:0,active:true}})
 assert(active[1].busy)
 assert.equal(sharedBases(active).length,0)
 assert(!board({a:{step:1,active:true}})[1].busy)
})
test('malformed cooking sessions and feed data are rejected',()=>{
 assert(!validRecord({id:'cook:2026-12-28',value:{progress:{},batches:[null]}}))
 assert(!validRecord({id:'feed:ah',value:{prices:{wi123:-1},cart:[]}}))
})
import {selectRecipes,balance} from './library.js'
import {basketLines,cartDraft} from './basket.js'
test('rank complete nutrient values before partial results, filter ingredient families and time',()=>{
 const products={a:{generic:'rice'},rice:{},b:{}}
 const recipes=['a','b','rice'].map((id,i)=>({id,minutes:20+i,items:[[id,1]]}))
 const info=([[id]])=>({n:{iron:{a:3,b:5,rice:20}[id]},missing:id==='rice'?{iron:['x']}: {}})
 const results=filters=>selectRecipes({products,recipes,info,filters,rated:()=>0,sort:'Most iron'}).map(([r])=>r.id)
 assert.deepEqual(results({}),['b','a','rice'])
 assert.deepEqual(results({include:['rice'],minutes:21}),['a'])
 assert.deepEqual(results({exclude:['rice']}),['b'])
 assert.equal(balance(info([['a']])),null)
})
test('AH draft excludes staples and accounts for existing quantities and manual overrides',()=>{
 const mk=id=>({id,url:'https://www.ah.nl/producten/product/wi'+id+'/test',price:2})
 const products={1:mk('1'),2:mk('2'),3:mk('3')}
 const lines=Object.values(products).map(p=>({p,packs:2}))
 const draft=cartDraft(basketLines({lines,products,cart:[{sku:'wi1',quantity:1}],always:{2:true},overrides:{1:3,3:0}}))
 assert.deepEqual(draft,[{sku:'wi1',url:products[1].url,current:1,target:3}])
})
