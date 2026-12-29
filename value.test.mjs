import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {execute} from './kitchen-tools.js'
import {recipeBook,withValues} from './value.js'
import {validRecord} from './validate.js'
import recipes from './public/recipes.json' with {type:'json'}

const week='2027-01-11'
const run=(name,args,db)=>execute(name,{week,...args},db).result
const catalog=Object.fromEntries(withValues(recipes).map(r=>[r.id,r]))

test('budget versions stay separate, have photos and instructions, and show actual portion prices',()=>{
 const value=Object.values(recipeBook(catalog,true))
 assert.equal(value.length,recipes.length)
 assert.deepEqual(Object.values(recipeBook(catalog)),recipes)
 const costs=[]
 for(const r of value.filter(x=>['Lunch','Dinner'].includes(x.slot))){
  assert(validRecord({id:'recipe:'+r.id,value:r}))
  assert(existsSync('public/images/'+r.image))
  const detail=run('get_recipe',{id:r.id,includeMicros:false})
  const original=run('get_recipe',{id:r.original,includeMicros:false})
  assert.equal(detail.originalId,r.original)
  assert.equal(original.budgetId,r.id)
  assert(detail.costPerPortion<original.costPerPortion,r.title)
  assert(detail.costPerPortion<=6)
  costs.push(detail.costPerPortion)
  for(const [id,q] of r.items){
   if(id==='chicken')assert.equal(q,150)
   if(id==='mie')assert(q<=110&&r.steps.some(s=>/boil.*mie/i.test(s)))
   if(id.startsWith('frozen-'))assert(r.steps.some(s=>s.includes('frozen')))
  }
 }
 costs.sort((a,b)=>a-b)
 assert.equal(costs.length,80)
 assert(Math.abs((costs[39]+costs[40])/2-4)<.2)
})
test('€70 covers 28 meals with a bare pantry, including every pack in the basket',()=>{
 for(let seed=1;seed<=12;seed++){
  const proposal=run('generate_week',{seed,budget:70})
  assert(proposal.checkout<=70)
  const {changes,result}=execute('set_week_plan',{week,days:proposal.days})
  assert.equal(result.weeklyCheckout,proposal.checkout)
  for(const day of result.days){
   assert.equal(day.meals.length,4)
   assert(day.protein>=150&&Math.abs(day.kcal-3000)<=200)
  }
  assert.equal(run('get_week_plan',{},changes).weeklyCheckout,proposal.checkout)
 }
 const fixed=run('set_week_plan',{preset:'value'})
 assert.equal(fixed.weeklyCheckout,68.90)
 const original=run('generate_week',{budget:70,useValue:false})
 assert(original.overBudget>0)
 assert(original.batches.every(b=>!b.id.startsWith('value-')))
})
test('budget rerolls, locked portions, exclusions, edited recipes, saved versions and higher shelf prices',()=>{
 const first=run('generate_week',{budget:70})
 const previous=first.batches.map(x=>x.id)
 const next=run('generate_week',{budget:70,previous,seed:2})
 assert(next.checkout<=70)
 assert(next.batches.some(x=>!previous.includes(x.id)))
 const id='value-pesto-pasta'
 const locked=run('generate_week',{budget:100,locks:[id],lockedPortions:{[id]:1.25}})
 assert(locked.days.some(day=>day.meals.some(m=>m.id===id&&m.qty===1.25)))
 const avoid=run('generate_week',{budget:100,excluded:['spinach','pepper']})
 assert(avoid.found)
 for(const x of avoid.batches)assert(!catalog[x.id].items.some(([k])=>['spinach','pepper','frozen-spinach','frozen-pepper'].includes(k)))
 const db=execute('save_recipe',{id,title:'My fusilli'}).changes
 assert.equal(run('get_recipe',{id},db).originalId,'pesto-pasta')
 const saved=run('search_recipes',{slot:'Saved'},{['heart:'+id]:true,'heart:pesto-pasta':true})
 assert.equal(saved.total,2)
 const high=run('set_week_plan',{preset:'value'},{'feed:ah':{prices:{wi531832:5.99}}})
 assert.equal(high.weeklyCheckout,74.90)
})
