import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import test from 'node:test'
import {generate} from './generator.js'
import {budget as budgetPreset,combine,slots,totals} from './model.js'
import foods from './public/products.json' with {type:'json'}
import packs from './public/alternatives.json' with {type:'json'}
import library from './public/recipes.json' with {type:'json'}
import micros from './public/micros.json' with {type:'json'}

const dict = list=>Object.fromEntries(list.map(x=>[x.id,x]))
const products = dict([...foods,...packs]), recipes = dict(library)
const plan = options=>generate({recipes,products,...options})
const ids = result=>result.days.flat().map(x=>x.id)
const uniqueIds = result=>[...new Set(ids(result))]
const savoryRe = /\b(bread|toast|cottage|spinach|cheese|tomato|avocado|omelette|savou?ry)\b/i

function isSavoryBreakfast(r) {
  const f = new Set(r.items.map(([k])=>products[k]?.generic||k))
  return savoryRe.test([...f,r.title].join(' ')) || (f.has('egg') && !f.has('banana') && !f.has('honey'))
}

function checkPrice(result,book=recipes,catalog=products,stock={}) {
  const t = totals(combine(result.days.flat(),book),catalog,micros,stock)
  assert.equal(result.checkout,t.checkout)
  assert(Math.abs(result.cost-t.cost)<1e-8)
  return t
}

function checkNutrition(result,book=recipes,kcal=3000,protein=150) {
  for (const day of result.days) {
    const {n} = totals(combine(day,book),products,micros)
    assert(Math.abs(n.kcal-kcal)<=200,`daily kcal ${n.kcal} outside ${kcal}±200`)
    assert(n.protein>=protein,`daily protein ${n.protein} below ${protein}`)
  }
}

// Build a self-contained ~100-recipe library (14 breakfasts, 35 lunches, 35 dinners, 14 snacks)
// that includes the starter budget recipes plus diverse synthetic recipes with varying cost/macros.
function buildSimulatedLargeLibrary({expensiveExtras=false}={}) {
  const baseById = recipes
  const starterIds = ['cottage-toast','balsamic-caprese','tomato-mozzarella','pesto-pasta','mushroom-pasta','banana-oats']
  const list = starterIds.filter(id=>baseById[id]).map(id=>structuredClone(baseById[id]))

  const carbs = [['rice',95],['pasta',100],['potato',250],['sweetpotato',250],['couscous',95],['udon',170],['tortilla',120]]
  const vegs = [['broccoli',120],['zucchini',130],['pepper',90],['spinach',60],['carrot',90],['mushroom',100],['tomato',100]]
  const sauces = [['pesto',25],['teriyaki',25],['soy',15],['curry',15],['lemon',15],['balsamic',12],['cumin',2]]
  const extras = [['feta',35],['mozzarella',50],['cheddar',25],['yogurt',45],['chickpeas',90],['beans',85],['peanut',20]]

  const addExtraCost = items=>expensiveExtras ? [...items,['oil',75],['feta',75]] : items

  for (let i=0;i<13;i++) {
    const bCarb = i%2===0 ? ['bread',80+((i%4)*15)] : ['oats',70+((i%3)*20)]
    const bProt = i%3===0 ? ['cottage',150+((i%3)*30)] : i%3===1 ? ['egg',120+((i%2)*60)] : ['yogurt',220]
    const bAdd = i%4===0 ? ['tomato',90] : i%4===1 ? ['spinach',50] : i%4===2 ? ['banana',110] : ['cheese',30]
    const validAdd = products[bAdd[0]] ? bAdd : ['feta',30]
    list.push({
      id:`sim-breakfast-${i}`,title:i%4===2?`Sweet Oat Bowl ${i}`:`Savory Toast ${i}`,
      slot:'Breakfast',minutes:10+(i%10),
      items:addExtraCost([bCarb,bProt,validAdd,['oil',5+(i%3)*3]])
    })
  }
  for (let i=0;i<13;i++) {
    const base = i%3===0 ? [['yogurt',200+(i%4)*50],['nuts',20+(i%4)*10],['honey',10+(i%3)*10]]
      : i%3===1 ? [['oats',60+(i%4)*25],['banana',100+(i%3)*40],['peanutbutter',15+(i%3)*10]]
      : [['cottage',150+(i%3)*40],['bread',50+(i%3)*20],['tomato',80]]
    list.push({
      id:`sim-snack-${i}`,title:`Sim Snack ${i}`,
      slot:'Snack',minutes:5+(i%8),
      items:addExtraCost(base)
    })
  }
  for (let i=0;i<33;i++) {
    const c = carbs[i%carbs.length], v = vegs[i%vegs.length], s = sauces[i%sauces.length], e = extras[i%extras.length]
    const cQty = Math.round(c[1]*(0.85+((i%4)*0.1)))
    list.push({
      id:`sim-lunch-${i}`,title:`Sim Chicken Lunch ${i}`,
      slot:'Lunch',minutes:25+(i%15),
      items:addExtraCost([['chicken',155+(i%4)*15],[c[0],cQty],v,s,e,['oil',5+(i%3)*3]])
    })
  }
  for (let i=0;i<33;i++) {
    const c = carbs[(i+2)%carbs.length], v = vegs[(i+3)%vegs.length], s = sauces[(i+1)%sauces.length], e = extras[(i+4)%extras.length]
    const cQty = Math.round(c[1]*(0.85+((i%4)*0.1)))
    list.push({
      id:`sim-dinner-${i}`,title:`Sim Chicken Dinner ${i}`,
      slot:'Dinner',minutes:30+(i%15),
      items:addExtraCost([['chicken',160+(i%4)*15],[c[0],cQty],v,s,e,['oil',6+(i%3)*3]])
    })
  }
  return dict(list)
}

test('empty pantry fits €100 with two 4+3 batches and meets targets every day',()=>{
  const result = plan({stock:{}})
  assert.equal(result.days.length,7)
  assert(result.checkout<=100)
  checkPrice(result)
  for (const [i,day] of result.days.entries()) {
    assert.deepEqual(day.map(x=>recipes[x.id].slot),slots)
    assert(day.every(x=>x.qty===1))
    assert.deepEqual(day.slice(1,3),result.days[i<4?0:4].slice(1,3))
    assert(isSavoryBreakfast(recipes[day[0].id]),`expected savory breakfast, got ${day[0].id}`)
  }
  checkNutrition(result)
  for (const slot of [1,2]) assert.notEqual(result.days[0][slot].id,result.days[4][slot].id)
})

test('seeded choice is repeatable, order independent and varies when there is room',()=>{
  const options = {budget:150,seed:1}
  const result = plan(options)
  assert.deepEqual(result,plan({...options,recipes:dict([...library].reverse())}))
  assert.notDeepEqual(result.days,plan({...options,seed:2}).days)
  assert.notEqual(result.days[0][0],result.days[1][0])
})

test('preferences and favorites affect choices without overriding time, meat or heat filters',()=>{
  const result = plan({budget:160,preferred:['rice'],favorites:['shawarma','udon','honey','breakfast']})
  const chosen = ids(result)
  assert(chosen.includes('shawarma') && chosen.includes('udon'))
  assert(chosen.some(id=>recipes[id].items.some(([key])=>key==='rice')))
  assert(!chosen.includes('honey') && !chosen.includes('breakfast'))
  const quick = plan({budget:160,maxMinutes:30,favorites:['shawarma']})
  assert(ids(quick).every(id=>recipes[id].minutes<=30))
  assert.equal(plan({maxMinutes:14}),null)
  const mixed=plan({excluded:['chicken'],maxMinutes:30,budget:150})
  assert(mixed)
  assert(ids(mixed).every(id=>recipes[id].items.every(([k])=>k!=='chicken')))
  assert.equal(plan({excluded:['chicken','pork','beef','pollock']}),null)
  assert.equal(plan({recipes:{}}),null)
})

test('generic exclusions cover alternate packs even when preferred, stocked and over budget',()=>{
  const alt = packs.find(p=>p.generic==='chicken')
  const book = dict(library.map(r=>({...r,items:r.items.map(([id,q])=>[id==='chicken'?alt.id:id,q])})))
  const stock = {[alt.id]:2310}
  const options = {recipes:book,stock,budget:0,preferred:['chicken','rice'],favorites:['peanut-lime']}
  assert.equal(plan({...options,excluded:['chicken','pork','beef','pollock']}),null)
  const result = plan({...options,excluded:['rice']})
  const t = checkPrice(result,book,products,stock)
  assert(t.lines.some(l=>l.p.id===alt.id && l.packs===0))
  assert(!t.lines.some(l=>l.p.id==='rice'))
  assert(result.checkout>0)
})

test('pool repeated fractional quantities across recipes before applying stock and pack rounding',()=>{
  const catalog = {chicken:{size:2,price:3,n:{kcal:200,protein:20}}}
  const book = dict(slots.map(slot=>({id:slot,slot,minutes:1,items:[['chicken',0.1],['chicken',0.2]]})))
  const input = {recipes:book,products:catalog,stock:{chicken:0.4}}
  const before = structuredClone(input)
  const result = generate(input)
  assert.deepEqual(input,before)
  assert.equal(result.checkout,12)
  checkPrice(result,book,catalog,input.stock)
  const stocked = generate({...input,stock:{chicken:8.4}})
  assert.equal(stocked.checkout,0)
  assert.equal(stocked.cost,result.cost)
})

test('unreachable budget returns the cheapest legal basket, including when favorites cost more',()=>{
  const result = plan({budget:1,favorites:['udon','shawarma']})
  const presetCheckout = totals(combine(Array.from({length:7},(_,i)=>budgetPreset(i)).flat(),recipes),products,micros).checkout
  assert(result.checkout<=presetCheckout,`expected <= €${presetCheckout}, got €${result.checkout}`)
  checkPrice(result)
  const favWeek = plan({budget:200,favorites:['udon','shawarma']})
  assert(result.checkout<favWeek.checkout)

  // Verify exact cheapest basket on a controlled 33-recipe subset (original starter set).
  const coreBook = dict(library.filter(r=>!r.id.startsWith('new-')))
  if (Object.keys(coreBook).length===33) {
    const coreMin = generate({recipes:coreBook,products,budget:1,favorites:['udon','shawarma']})
    assert.equal(coreMin.checkout,97.65)
    checkPrice(coreMin,coreBook)
  }
})

test('daily protein and energy targets take priority over favorites within budget',()=>{
  const product = (kcal,protein)=>({size:1000,price:1,n:{kcal,protein}})
  const catalog = {
    chicken:product(900,55),bread:product(600,20),banana:product(600,20),
    snack:product(600,20),light:product(100,20),low:product(600,1)
  }
  const recipe = (slot,id,key=id)=>({id,slot,minutes:5,items:[[key,100]]})
  const book = dict([
    recipe('Breakfast','bread'),recipe('Breakfast','banana'),
    recipe('Lunch','lunch','chicken'),recipe('Dinner','dinner','chicken'),
    recipe('Snack','snack'),recipe('Snack','light'),recipe('Snack','low')
  ])
  const result = generate({recipes:book,products:catalog,favorites:['light','low']})
  assert.deepEqual(result.days[0].map(x=>x.id),['bread','lunch','dinner','snack'])
})

test('reroll keeps locked recipes, changes the menu and handles a fully locked week',()=>{
  const previous = ids(plan({seed:23}))
  const next = plan({seed:23,previous,locks:[previous[1]]})
  assert(ids(next).includes(previous[1]))
  assert(ids(next).some(id=>!previous.includes(id)))
  assert.equal(plan({previous,locks:[...new Set(previous)]}),null)
})

test('simulated ~100-recipe library stays fast, feasible under €100, keeps starter budget recipes and varies across seeds',()=>{
  const large = buildSimulatedLargeLibrary()
  assert.equal(Object.keys(large).length,98)
  const counts = Object.values(large).reduce((a,r)=>(a[r.slot]=(a[r.slot]||0)+1,a),{})
  assert.deepEqual(counts,{Breakfast:14,Lunch:35,Dinner:35,Snack:14})

  // Measure runtime and check €100 feasibility + nutrition + seed variety
  const distinctPlans = new Set()
  const times = []
  for (let seed=1;seed<=10;seed++) {
    const t0 = performance.now()
    const result = generate({recipes:large,products,budget:100,seed})
    times.push(performance.now()-t0)
    assert(result,`seed ${seed} failed to find a €100 plan`)
    assert(result.checkout<=100,`seed ${seed} exceeded €100: ${result.checkout}`)
    checkPrice(result,large)
    checkNutrition(result,large,3000,150)
    distinctPlans.add(uniqueIds(result).sort().join(','))
  }
  const maxMs = Math.max(...times)
  assert(maxMs<200,`expected fast generation on 100 recipes, max was ${maxMs.toFixed(1)}ms`)
  assert(distinctPlans.size>=4,`expected variation across seeds, got ${distinctPlans.size} unique plans`)

  // Even if all 92 non-starter recipes are bloated/expensive and favorited, starter budget recipes stay candidates so €100 stays feasible.
  const adversarial = buildSimulatedLargeLibrary({expensiveExtras:true})
  const expensiveFavs = Object.keys(adversarial).filter(id=>id.startsWith('sim-'))
  const rescued = generate({recipes:adversarial,products,budget:100,favorites:expensiveFavs,seed:5})
  assert(rescued && rescued.checkout<=100,`expected €100 feasibility via starter budget candidates, got ${rescued?.checkout}`)
  checkPrice(rescued,adversarial)
  checkNutrition(rescued,adversarial,3000,150)
})

test('locks survive pruning in a ~100-recipe library, even for expensive or 1-star recipes',()=>{
  const large = buildSimulatedLargeLibrary()
  // Add an intentionally expensive, low-priority recipe in each slot that naive pruning would drop.
  const outlierB = {id:'zzz-outlier-b',title:'Expensive Sweet Breakfast',slot:'Breakfast',minutes:20,items:[['banana',140],['honey',40],['oil',60],['feta',40]]}
  const outlierL = {id:'zzz-outlier-l',title:'Expensive Outlier Lunch',slot:'Lunch',minutes:55,items:[['chicken',165],['udon',200],['oil',60],['feta',60],['sesame',25]]}
  const outlierD = {id:'zzz-outlier-d',title:'Expensive Outlier Dinner',slot:'Dinner',minutes:55,items:[['chicken',165],['udon',200],['oil',60],['cheddar',60],['nuts',30]]}
  const outlierS = {id:'zzz-outlier-s',title:'Expensive Outlier Snack',slot:'Snack',minutes:15,items:[['yogurt',250],['nuts',40],['oil',40],['feta',40]]}
  const book = {...large,
    [outlierB.id]:outlierB,[outlierL.id]:outlierL,[outlierD.id]:outlierD,[outlierS.id]:outlierS
  }
  const ratings = {[outlierB.id]:1,[outlierL.id]:1,[outlierD.id]:1,[outlierS.id]:1}

  for (const locked of [[outlierB.id],[outlierL.id],[outlierD.id],[outlierS.id],[outlierL.id,outlierD.id]]) {
    const res = generate({recipes:book,products,budget:160,locks:locked,ratings,seed:3})
    assert(res,`failed to keep lock ${locked}`)
    const picked = uniqueIds(res)
    for (const id of locked) assert(picked.includes(id),`lock ${id} was pruned`)
    checkPrice(res,book)
  }

  // Over-constrained locks (>1 breakfast or missing recipe) return null
  assert.equal(generate({recipes:book,products,locks:['cottage-toast','sim-breakfast-0']}),null)
  assert.equal(generate({recipes:book,products,locks:['nonexistent-id']}),null)
})

test('ratings improve selection odds for high stars, strongly discourage 1 star, and treat 0 as unrated',()=>{
  const large = buildSimulatedLargeLibrary()
  // 0 behaves identically to omitting the rating
  const unratedPlan = generate({recipes:large,products,budget:120,seed:7})
  const zeroRated = Object.fromEntries(Object.keys(large).map(id=>[id,0]))
  const zeroPlan = generate({recipes:large,products,budget:120,seed:7,ratings:zeroRated})
  assert.deepEqual(zeroPlan,unratedPlan)

  // Rating every chosen recipe from a baseline plan as 1 star strongly discourages all of them.
  const picked = uniqueIds(unratedPlan)
  const oneStarAll = Object.fromEntries(picked.map(id=>[id,1]))
  const avoided = generate({recipes:large,products,budget:120,seed:7,ratings:oneStarAll})
  assert(avoided)
  const avoidedIds = uniqueIds(avoided)
  assert.equal(picked.filter(id=>avoidedIds.includes(id)).length,0,'expected 1-star recipes to be avoided')

  // Higher ratings (5 stars) substantially improve odds across seeds
  const targetL = 'sim-lunch-12', targetD = 'sim-dinner-17'
  let hitsUnrated = 0, hits5 = 0
  for (let seed=1;seed<=15;seed++) {
    const a = uniqueIds(generate({recipes:large,products,budget:130,seed}))
    const b = uniqueIds(generate({recipes:large,products,budget:130,seed,ratings:{[targetL]:5,[targetD]:5}}))
    if (a.includes(targetL)) hitsUnrated++
    if (a.includes(targetD)) hitsUnrated++
    if (b.includes(targetL)) hits5++
    if (b.includes(targetD)) hits5++
  }
  assert(hits5>hitsUnrated+10,`expected 5-star recipes to be chosen much more often (${hits5} vs ${hitsUnrated})`)

  // Controlled tie: 5 > 4 > 3 > unrated(0) > 2 > 1
  const catalog = {chicken:{size:1000,price:2,n:{kcal:750,protein:40}}}
  const make = (slot,id)=>({id,slot,minutes:10,items:[['chicken',100]]})
  const book = dict([
    make('Breakfast','b1'),
    make('Snack','s1'),
    make('Lunch','l-5'),make('Lunch','l-4'),make('Lunch','l-3'),make('Lunch','l-0'),make('Lunch','l-2'),make('Lunch','l-1'),
    make('Dinner','d-5'),make('Dinner','d-4'),make('Dinner','d-3'),make('Dinner','d-0'),make('Dinner','d-2'),make('Dinner','d-1'),
  ])
  const rMap = {'l-5':5,'l-4':4,'l-3':3,'l-0':0,'l-2':2,'l-1':1,'d-5':5,'d-4':4,'d-3':3,'d-0':0,'d-2':2,'d-1':1}
  const top = generate({recipes:book,products:catalog,ratings:rMap,seed:1})
  assert.deepEqual([top.days[0][1].id,top.days[4][1].id].sort(),['l-4','l-5'])
  assert.deepEqual([top.days[0][2].id,top.days[4][2].id].sort(),['d-4','d-5'])

  // Without 4/5 stars, 3 beats unrated, unrated beats 2, 2 beats 1
  const mid = generate({recipes:book,products:catalog,ratings:rMap,excluded:[],locks:['l-0'],seed:1})
  assert(uniqueIds(mid).includes('l-5'))
  const lowBook = dict([make('Breakfast','b1'),make('Snack','s1'),make('Lunch','l-0'),make('Lunch','l-2'),make('Lunch','l-1'),make('Dinner','d-0'),make('Dinner','d-2'),make('Dinner','d-1')])
  const low = generate({recipes:lowBook,products:catalog,ratings:{'l-0':0,'l-2':2,'l-1':1,'d-0':0,'d-2':2,'d-1':1},seed:1})
  assert(!uniqueIds(low).includes('l-1') && !uniqueIds(low).includes('d-1'))
})

test('minRating hard-filters recipes below threshold and excludes unrated when > 0',()=>{
  const large = buildSimulatedLargeLibrary()
  const ratings = {
    'cottage-toast':4,'sim-breakfast-0':3,'sim-breakfast-1':0,
    'banana-oats':5,'sim-snack-0':2,
    'balsamic-caprese':4,'tomato-mozzarella':5,'sim-lunch-0':3,'sim-lunch-1':1,
    'pesto-pasta':4,'mushroom-pasta':5,'sim-dinner-0':2,
  }
  const filtered = generate({recipes:large,products,ratings,minRating:4,budget:120,seed:2})
  assert(filtered)
  for (const id of uniqueIds(filtered)) {
    assert((ratings[id]||0)>=4,`recipe ${id} had rating ${ratings[id]||0} < 4`)
  }
  checkPrice(filtered,large)

  // minRating > 0 excludes all unrated recipes
  assert.equal(generate({recipes:large,products,ratings:{},minRating:1}),null)
  assert.equal(generate({recipes:large,products,minRating:1}),null)
  // minRating === 0 allows unrated recipes
  assert(generate({recipes:large,products,ratings:{},minRating:0}))
  // Locked recipe below minRating or unrated cannot pass hard filter
  assert.equal(generate({recipes:large,products,ratings,minRating:4,locks:['sim-breakfast-0']}),null)
  assert.equal(generate({recipes:large,products,ratings,minRating:4,locks:['sim-breakfast-2']}),null)
})

test('custom kcal and protein targets steer meal selection in both small and large libraries',()=>{
  const large = buildSimulatedLargeLibrary()
  const light = generate({recipes:large,products,budget:120,kcal:2300,protein:125,seed:4})
  assert(light)
  checkPrice(light,large)
  checkNutrition(light,large,2300,125)

  const heavy = generate({recipes:large,products,budget:120,kcal:3400,protein:185,seed:4})
  assert(heavy)
  checkPrice(heavy,large)
  checkNutrition(heavy,large,3400,185)

  // Controlled fixture verifying custom kcal & protein override default 3000/150
  const product = (kcal,protein)=>({size:1000,price:1,n:{kcal,protein}})
  const catalog = {
    chicken:product(600,45),
    lightB:product(400,20),heavyB:product(900,20),
    lowProtS:product(400,5),highProtS:product(400,45),
  }
  const make = (slot,id,key)=>({id,slot,minutes:5,items:[[key,100]]})
  const book = dict([
    make('Breakfast','lightB','lightB'),make('Breakfast','heavyB','heavyB'),
    make('Lunch','l1','chicken'),make('Dinner','d1','chicken'),
    make('Snack','lowProtS','lowProtS'),make('Snack','highProtS','highProtS'),
  ])
  const lowTarget = generate({recipes:book,products:catalog,kcal:2000,protein:130,favorites:['heavyB','lowProtS']})
  assert.deepEqual(lowTarget.days[0].map(x=>x.id),['lightB','l1','d1','highProtS'])

  const highTarget = generate({recipes:book,products:catalog,kcal:2500,protein:90,favorites:['lightB']})
  assert.deepEqual(highTarget.days[0].map(x=>x.id),['heavyB','l1','d1','lowProtS'])
})

test('mixed mince respects both exclusions and premium packs stay out of automatic plans',()=>{
  for(const key of ['beef','pork']){
    const result=plan({excluded:[key],favorites:['greek-meatballs','smoky-mince']})
    assert(ids(result).every(id=>recipes[id].items.every(([k])=>k!==key&&k!=='mixedmince')))
  }
  const opts={excluded:['beef','pork','chicken'],budget:150}
  const fish=plan(opts)
  assert(ids(fish).includes('pollock-feta')&&ids(fish).includes('pollock-curry'))
  assert.equal(plan({...opts,products:{...products,pollock:{...products.pollock,price:8}}}),null)
})

test('quick weeks have two distinct lunches and dinners at both 15 and 20 minutes',()=>{
 for(const maxMinutes of [15,20]){
  const result=plan({maxMinutes})
  assert(result.checkout<=100)
  assert(ids(result).every(id=>recipes[id].minutes<=maxMinutes))
  for(const slot of [1,2])assert.notEqual(result.days[0][slot].id,result.days[4][slot].id)
  checkPrice(result)
 }
})
