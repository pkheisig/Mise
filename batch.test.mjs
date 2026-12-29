import test from 'node:test'
import assert from 'node:assert/strict'
import {execute} from './kitchen-tools.js'
import {validRecord} from './validate.js'
import {batchBook,chickenSplit,cookSession,completeChicken,chickenView} from './batch.js'
import {withValues} from './value.js'
import {workflow} from './cook.js'
import {signature,pairPenalty} from './planning.js'
import library from './public/recipes.json' with {type:'json'}
import foods from './public/products.json' with {type:'json'}
import packs from './public/alternatives.json' with {type:'json'}

const dict=list=>Object.fromEntries(list.map(x=>[x.id,x]))
const products=dict([...foods,...packs]),recipes=dict(withValues(library))
const week='2027-01-11'
const run=(action,args,db)=>execute('manage_cook_session',{week,action,...args},db)

test('one prep works on all original and budget strip mains without changing raw ingredients',()=>{
 const mains=Object.values(batchBook(recipes,products)).filter(r=>['Lunch','Dinner'].includes(r.slot))
 assert.equal(mains.length,144)
 for(const r of mains){
  const before=JSON.stringify(r)
  const session=cookSession(recipes,products,[[r.id,1]],'pot')
  const cooked=session.recipes[r.id]
  assert.deepEqual(cooked.items,r.items)
  assert(cooked.steps.every(s=>s&&!/undefined|Whisk (olive|sunflower) oil\./i.test(s)))
  assert(!workflow(cooked).some(s=>s.station==='Pan'))
  assert.match(cooked.steps.at(-1),/cooked chicken/)
  assert.equal(JSON.stringify(r),before)
 }
})

test('custom instructions, ingredient changes and other meats are never rewritten',()=>{
 const edited={...recipes,honey:{...recipes.honey,steps:['Cook differently']},udon:{...recipes.udon,items:[['chicken',200]]}}
 const beef=library.find(r=>r.items.some(([k])=>k==='beef'))
 const pairs=[['honey',2],['udon',1],[beef.id,3],['shawarma',3]]
 const air=cookSession(edited,products,pairs,'air')
 assert.deepEqual(air.chicken.ids,['shawarma'])
 assert.match(chickenView(air).instructions[0],/single layer/)
 for(const [id] of pairs.slice(0,3))assert.deepEqual(air.recipes[id].steps,edited[id].steps)
 assert.equal(cookSession(edited,products,pairs).chicken,undefined)
 assert.throws(()=>cookSession(recipes,{...products,chicken:{...products.chicken,url:''}},pairs,'pot'))
})

test('yield uses raw share, supports fractional portions and conserves rounded grams',()=>{
 const set={a:{items:[['chicken',165]]},b:{items:[['chicken',150]]}}
 const result=chickenSplit(set,[['a',1.5],['b',1]],['a','b'],301)
 assert.equal(result.rawGrams,397.5)
 assert.deepEqual(result.parts.map(x=>x.cookedGrams),[187,114])
 const s=cookSession(recipes,products,[['shawarma',2]],'air')
 for(const n of [-1,0,5000,12.5])assert.throws(()=>completeChicken(s,n))
 completeChicken(s)
 assert.equal(chickenView(s).parts[0].percent,100)
 assert.throws(()=>completeChicken(s))
})

test('one prep preference, exclusions, budget, shared starches and resumed cooking via MCP',()=>{
 const prefs=execute('update_preferences',{generator:{batchChicken:true,budget:70}}).changes
 const generated=execute('generate_week',{week},prefs).result
 assert(generated.checkout<=70&&generated.dailyAverage.protein>=150)
 assert.equal(generated.chicken.rawGrams,2100)
 assert.equal(execute('generate_week',{week,excluded:['chicken']},prefs).result.found,false)
 let db={...prefs,...execute('set_week_plan',{preset:'value',week}).changes}
 const start=run('start',{},db)
 db={...db,...start.changes}
 assert.equal(start.result.chicken.method,'pot')
 assert(start.result.board.every(x=>x.waitingForChicken))
 const recipeId=start.result.board[0].id
 assert.throws(()=>run('next_step',{recipeId},db),/chicken first/)
 const id='cook:'+week
 assert(!validRecord({id,value:{...db[id],chicken:{...db[id].chicken,ids:['missing']}}}))
 for(const base of ['wi470852','pasta'])db={...db,...run('complete_shared_base',{base},db).changes}
 const done=run('complete_chicken',{cookedGrams:1470},db)
 assert.deepEqual(done.result.chicken.parts.map(p=>p.cookedGrams),[420,420,315,315])
 assert(done.result.board.every(x=>!x.waitingForChicken&&x.step===1))
 assert(run('next_step',{recipeId},{...db,...done.changes}).result.board.some(x=>x.step===2))
})

test('pairing varies the top three and respects prices, exclusions and planned editions',()=>{
 const date=week
 const args={date,limit:3,pairWith:'honey'}
 const related=execute('suggest_meals',args).result.suggestions
 assert.equal(related.length,3)
 assert(related.every(x=>x.id!=='honey'&&x.reason.includes('chicken')&&Number.isFinite(x.basket)))
 const profiles=related.map(x=>signature(new Set(recipes[x.id].items.map(([k])=>k))))
 assert(new Set(profiles.map(x=>x.starch)).size>1)
 assert(new Set(profiles.map(x=>x.flavour)).size>1)
 assert(pairPenalty(profiles[0],profiles[0])<pairPenalty(profiles[0],profiles[1]))
 const prefs=execute('update_preferences',{generator:{excluded:['chicken'],maxMinutes:30}}).changes
 const other=execute('suggest_meals',{date,pairWeek:true,slot:'Lunch'},prefs).result.suggestions
 assert(other.length&&other.every(x=>recipes[x.id].minutes<=30&&!recipes[x.id].items.some(([k])=>k==='chicken')))
 const db=execute('set_week_plan',{week,preset:'value'}).changes
 const ids=new Set(Object.values(db).flat().map(x=>x.id))
 const matches=execute('suggest_meals',{date,pairWith:'value-pesto-pasta'},db).result.suggestions
 assert(matches.every(x=>!ids.has(x.id)))
 assert.throws(()=>execute('suggest_meals',{date,pairWith:'unknown'}))
})
