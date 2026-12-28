import assert from 'node:assert/strict'
import test from 'node:test'
import {tools,execute} from './kitchen-tools.js'
import {sorts} from './library.js'
import {validRecord} from './validate.js'
import {dateAt,monday,week} from './model.js'

const WEEK='2026-12-28' // Monday
const WED='2026-12-30'  // Wednesday in WEEK
const NEXT_WEEK='2027-01-04'
const FAKE_DATA_URI='data:image/jpeg;base64,'+'A'.repeat(2048)

function apply(records,changes){
  return {...records,...changes}
}

test('tool manifest: schemas, annotations, dynamic sorts, and safety boundaries',()=>{
  assert(Array.isArray(tools)&&tools.length>=25)
  const names=new Set()
  for(const t of tools){
    assert.equal(typeof t.name,'string')
    assert(!names.has(t.name),`duplicate tool ${t.name}`)
    names.add(t.name)
    assert.equal(typeof t.description,'string')
    assert(t.description.length>10)
    assert.equal(t.inputSchema?.type,'object')
    assert.equal(typeof t.annotations?.readOnlyHint,'boolean')
    assert(!t.inputSchema.required?.includes('revision'),`revision should not be required on ${t.name}`)
    assert(!/transfer|auth|grant|token|secret/i.test(t.name),`disallowed tool name ${t.name}`)
  }

  const searchTool=tools.find(t=>t.name==='search_recipes')
  assert.deepEqual(searchTool.inputSchema.properties.sort.enum,sorts)
  const prefTool=tools.find(t=>t.name==='update_preferences')
  assert.deepEqual(prefTool.inputSchema.properties.display.properties.order.enum,sorts)

  assert.throws(()=>execute('no_such_tool',{},{}),/Unknown tool/)
  assert.throws(()=>execute('search_recipes','bad',{}),/plain object/)
})

test('purity and privacy: never mutates input records or exposes grants/auth/data URIs',()=>{
  const records={
    'grant:abc':{id:'abc',scope:'write',secret:'top-secret'},
    'auth:key':'0123456789abcdef',
    'recipe:honey':{
      id:'honey',title:'Custom Honey Chicken',slot:'Lunch',minutes:35,
      items:[['chicken',165],['rice',100]],
      steps:['Cook rice.','Cook chicken.'],
      keep:'Refrigerate.',
      image:FAKE_DATA_URI,
    },
    'pantry:2026-12-28':{rice:200},
  }
  const snapshotBefore=JSON.stringify(records)

  for(const [name,args] of [
    ['get_preferences',{}],
    ['search_recipes',{query:'honey'}],
    ['get_recipe',{id:'honey'}],
    ['get_week_plan',{week:WED}],
    ['get_shopping_list',{week:WED}],
  ]){
    const out=execute(name,args,records)
    assert.equal('changes' in out,false,`${name} must not return changes`)
    const serialized=JSON.stringify(out.result)
    assert(!serialized.includes('top-secret'),`${name} leaked grant`)
    assert(!serialized.includes('0123456789abcdef'),`${name} leaked auth`)
    assert(!serialized.includes('data:image/jpeg;base64,'),`${name} echoed data URI`)
  }

  const edit=execute('save_recipe',{id:'honey',minutes:30},records)
  assert.equal(edit.result.hasImage,true)
  assert.equal(edit.result.image,null)
  assert.equal(edit.result.imageType,'custom')
  assert(!JSON.stringify(edit.result).includes('data:image/'))
  // Preserves existing custom photo in stored change
  assert.equal(edit.changes['recipe:honey'].image,FAKE_DATA_URI)
  assert(validRecord({id:'recipe:honey',value:edit.changes['recipe:honey']}))

  // Original records object was never mutated
  assert.equal(JSON.stringify(records),snapshotBefore)
})

test('search_recipes: filters, ratings, saved, inStock, pagination, and sorts',()=>{
  const records={
    'rating:honey':5,
    'heart:honey':true,
    'heart:udon':true,
    'pantry:2026-12-28':{chicken:5000,rice:5000,broccoli:5000,pepper:5000,edamame:5000,soy:5000,honey:5000,garlic:5000,paprika:5000,ginger:5000,yogurt:5000,bang:5000,sesame:5000,spring:5000,oil:5000},
  }

  const all=execute('search_recipes',{limit:5,offset:0},records)
  assert.equal(all.result.recipes.length,5)
  assert(all.result.total>20)

  const saved=execute('search_recipes',{slot:'Saved'},records)
  assert.equal(saved.result.total,2)
  assert.deepEqual(saved.result.recipes.map(r=>r.id).sort(),['honey','udon'])

  const filtered=execute('search_recipes',{
    slot:'Lunch',
    sort:'Highest rated',
    filters:{rating:5,appliance:'Air fryer',inStock:true,include:['chicken']},
    week:WED,
  },records)
  assert.equal(filtered.result.total,1)
  assert.equal(filtered.result.recipes[0].id,'honey')
  assert.equal(filtered.result.recipes[0].rating,5)
  assert.equal(filtered.result.recipes[0].saved,true)

  const proteinSorted=execute('search_recipes',{sort:'Most protein',limit:5},records)
  for(let i=1;i<proteinSorted.result.recipes.length;i++){
    assert(proteinSorted.result.recipes[i-1].protein>=proteinSorted.result.recipes[i].protein)
  }

  // Dynamic nutrient rankings & balance score from library.js
  const ironSorted=execute('search_recipes',{sort:'Most iron',limit:5},records)
  assert.equal(ironSorted.result.recipes.length,5)
  assert(ironSorted.result.recipes[0].rankValue>0)
  assert(ironSorted.result.recipes[0].rankValue>=ironSorted.result.recipes[1].rankValue)

  const balanced=execute('search_recipes',{sort:'Balance score',limit:5},records)
  assert(balanced.result.recipes[0].balanceScore>=balanced.result.recipes[1].balanceScore)
})

test('nutrition per recipe, scaled batch, and ad-hoc analyze_nutrition with micros coverage and missing',()=>{
  const rec=execute('get_recipe',{id:'honey',portions:4,week:WEEK},{'pantry:2026-12-28':{chicken:200}}).result
  assert.equal(rec.portions,4)
  assert.equal(rec.weekStart,WEEK)
  // Fiber must not be double-counted (raw single portion honey fiber is ~12.21g, not 24.42g)
  assert(rec.nutrition.perPortion.macros.fiber>10&&rec.nutrition.perPortion.macros.fiber<15)
  assert.equal(rec.nutrition.perPortion.coverage.macros.total,8)
  assert(rec.nutrition.perPortion.coverage.micros.total>=20)
  // Bang bang sauce lacks vitC in USDA micros
  assert(rec.nutrition.perPortion.missing.vitC.foods.some(f=>f.includes('bang')))
  assert.equal(rec.nutrition.perPortion.missing.vitC.total,rec.ingredients.length)
  assert(rec.nutrition.perPortion.missing.vitC.covered<rec.ingredients.length)
  // Batch nutrition scales linearly by portions
  assert(Math.abs(rec.nutrition.batch.macros.kcal-rec.nutrition.perPortion.macros.kcal*4)<0.5)
  // Pantry stock reduced chicken packs needed (4*165=660g - 200g = 460g -> 2 packs of 350g)
  const chickenLine=rec.ingredients.find(l=>l.productId==='chicken')
  assert.equal(chickenLine.have,200)
  assert.equal(chickenLine.packs,2)

  const adhoc=execute('analyze_nutrition',{
    meals:[{recipeId:'honey',qty:2}],
    items:[{productId:'bang',amount:10}],
    divisor:2,
  },{}).result
  assert.equal(adhoc.divisor,2)
  assert(adhoc.perUnit.nutrition.macros.kcal>0)
  assert(adhoc.nutrition.missing.vitC.foods.length>=1)
  assert.equal(adhoc.nutrition.missing.vitC.foods.filter(x=>x.includes('bang')).length,1)
})

test('products: search, inspect, live AH feed prices, compare_products, and save_product',()=>{
  const feedRecords={
    'feed:ah':{
      cartDate:WEEK,
      cart:[],
      prices:{wi531832:7.50}, // chicken SKU
    },
  }
  const prod=execute('get_product',{id:'chicken'},feedRecords).result
  assert.equal(prod.price,7.5)
  assert.equal(prod.livePrice,true)
  assert(prod.usdaMatch)
  assert(prod.variants.length>=2)
  assert(prod.usedInRecipeCount>0)

  // Search products with generic filter
  const search=execute('search_products',{generic:'chicken',limit:10},feedRecords).result
  assert(search.total>=3)

  // Compare generic pack options for 1060g chicken (530g*2=12.98 vs 770g*2=15.00 or 770+300=11.49)
  const cmp=execute('compare_products',{generic:'chicken',requiredAmount:1060},{}).result
  assert.equal(cmp.mode,'products')
  assert(cmp.cheapestCombination)
  assert(cmp.cheapestCombination.cost<=13)
  assert(cmp.products.every(p=>p.packsForRequired>=1&&p.costForRequired>0))

  // Weekly packs comparison mode
  const weeklyCmp=execute('compare_products',{week:WEEK},{'start:week':WEEK}).result
  assert.equal(weeklyCmp.mode,'weekly_packs')
  assert(Array.isArray(weeklyCmp.swaps))
  assert(Array.isArray(weeklyCmp.mixedPackOffers))

  // Create pack variant via variantOf
  const variant=execute('save_product',{
    variantOf:'chicken',
    name:'Local Butcher Chicken Thighs',
    size:1000,
    price:9.99,
    url:'',
  },{})
  assert.equal(variant.result.created,true)
  assert.equal(variant.result.product.generic,'chicken')
  assert.equal(variant.result.product.unit,'g')
  assert(validRecord({id:'product:'+variant.result.product.id,value:variant.changes['product:'+variant.result.product.id]}))

  // Reject duplicate AH SKU and unit mutation on existing product
  assert.throws(()=>execute('save_product',{
    name:'Duplicate Chicken',size:500,unit:'g',price:5,
    url:'https://www.ah.nl/producten/product/wi531832/duplicate',
    n:{kcal:155,protein:19,fat:8.8,carbs:0},
  },{}),/already exists/)
  assert.throws(()=>execute('save_product',{id:'chicken',unit:'ml'},{}),/Cannot change unit/)
})

test('recipes: create, duplicate, rate, favorite, and step checkmarks',()=>{
  let records={}
  const created=execute('save_recipe',{
    title:'Simple Chicken Rice',
    slot:'Lunch',
    minutes:25,
    items:[{productId:'chicken',amount:100},{productId:'chicken',amount:50},{productId:'rice',amount:100}],
    steps:['Cook rice in the rice cooker.','Pan-fry chicken for 10 min.'],
    keep:'Chill promptly.',
  },records)
  assert.equal(created.result.created,true)
  assert.equal(created.result.id,'simple-chicken-rice')
  assert.equal(created.changes['recipe:simple-chicken-rice'].items.find(([k])=>k==='chicken')[1],150)
  assert.equal(created.changes['step:simple-chicken-rice.0'],false)
  assert.equal(created.changes['step:simple-chicken-rice.1'],false)
  records=apply(records,created.changes)

  const dup=execute('duplicate_recipe',{sourceId:'simple-chicken-rice',title:'Simple Chicken Rice v2'},records)
  assert.equal(dup.result.id,'simple-chicken-rice-v2')
  records=apply(records,dup.changes)

  const rated=execute('rate_recipe',{id:'simple-chicken-rice',rating:4},records)
  assert.equal(rated.changes['rating:simple-chicken-rice'],4)
  records=apply(records,rated.changes)

  const fav=execute('set_favorite',{id:'simple-chicken-rice',saved:true},records)
  assert.equal(fav.changes['heart:simple-chicken-rice'],true)
  records=apply(records,fav.changes)

  const stepOn=execute('set_recipe_steps',{id:'simple-chicken-rice',step:0,done:true},records)
  assert.equal(stepOn.changes['step:simple-chicken-rice.0'],true)
  records=apply(records,stepOn.changes)

  const view=execute('get_recipe',{id:'simple-chicken-rice'},records).result
  assert.equal(view.rating,4)
  assert.equal(view.saved,true)
  assert.equal(view.steps[0].done,true)
  assert.equal(view.steps[1].done,false)

  const reset=execute('set_recipe_steps',{id:'simple-chicken-rice',reset:true},records)
  assert.equal(reset.changes['step:simple-chicken-rice.0'],false)
  assert.equal(reset.changes['step:simple-chicken-rice.1'],false)
})

test('week planner: generate_week, set_week_plan, set_day_plan, schedule_recipe, get_week_plan',()=>{
  const proposal=execute('generate_week',{
    week:WED,
    budget:100,
    maxMinutes:45,
    kcal:3000,
    protein:150,
    locks:['balsamic-caprese'],
    seed:7,
  },{})
  assert.equal('changes' in proposal,false)
  assert.equal(proposal.result.found,true)
  assert.equal(proposal.result.weekStart,WEEK)
  assert.equal(proposal.result.days.length,7)
  assert(proposal.result.batches.some(b=>b.id==='balsamic-caprese'))

  // Infeasible lock (honey contains bang sauce, excluded by generator rules) returns found:false cleanly
  const infeasible=execute('generate_week',{week:WED,locks:['honey']},{})
  assert.equal(infeasible.result.found,false)
  assert.equal(typeof infeasible.result.reason,'string')

  // Reroll with previous avoids repeating the exact same week
  const prevIds=proposal.result.batches.map(b=>b.id)
  const reroll=execute('generate_week',{week:WED,budget:100,maxMinutes:45,previous:prevIds,seed:8},{})
  assert.equal(reroll.result.found,true)
  assert.notDeepEqual(reroll.result.batches.map(b=>b.id).sort(),prevIds.sort())

  // Apply generated proposal via set_week_plan
  let records={}
  const applied=execute('set_week_plan',{week:WED,days:proposal.result.days},records)
  assert.equal(Object.keys(applied.changes).length,7)
  assert(applied.changes['plan:'+WEEK])
  records=apply(records,applied.changes)

  // Check get_week_plan matches
  const planView=execute('get_week_plan',{week:WEEK,includeMicros:true},records).result
  assert.equal(planView.isDefaultStarter,false)
  assert.equal(planView.weeklyCheckout,proposal.result.checkout)
  assert(planView.nutrition.weekly.micros.iron>0)

  // Incremental set_day_plan add, swap, remove
  const added=execute('set_day_plan',{date:WEEK,action:'add',recipeId:'yogurt',qty:0.5},records)
  const newLen=added.result.meals.length
  records=apply(records,added.changes)
  const swapped=execute('set_day_plan',{date:WEEK,action:'swap',index:newLen-1,recipeId:'banana-oats',qty:1},records)
  assert.equal(swapped.result.meals[newLen-1].id,'banana-oats')
  records=apply(records,swapped.changes)
  const removed=execute('set_day_plan',{date:WEEK,action:'remove',index:newLen-1},records)
  assert.equal(removed.result.meals.length,newLen-1)
  records=apply(records,removed.changes)

  // Schedule a recipe explicitly & clear it
  const sched=execute('schedule_recipe',{recipeId:'banana-oats',week:WEEK,portionsByDate:{[WEEK]:2,[WED]:1.5}},records)
  assert.equal(sched.result.scheduledByDate[WEEK],2)
  assert.equal(sched.result.scheduledByDate[WED],1.5)
  assert.equal(Object.keys(sched.changes).length,2)
  records=apply(records,sched.changes)

  // Setting unchanged quantity omits changes (compatible with integrations.js validate)
  const noop=execute('schedule_recipe',{recipeId:'banana-oats',week:WEEK,portionsByDate:{[WEEK]:2}},records)
  assert.equal('changes' in noop,false)

  const cleared=execute('schedule_recipe',{recipeId:'banana-oats',week:WEEK,totalPortions:0},records)
  assert.equal(cleared.result.scheduledByDate[WEEK],0)
  assert.equal(cleared.result.scheduledByDate[WED],0)

  // Presets: budget and copy_previous
  const budgetRes=execute('set_week_plan',{week:WEEK,preset:'budget'},records)
  records=apply(records,budgetRes.changes)
  const copied=execute('set_week_plan',{week:NEXT_WEEK,preset:'copy_previous'},records)
  assert.deepEqual(copied.changes['plan:'+NEXT_WEEK],records['plan:'+WEEK])
})

test('shopping list, pantry stock, carry over, cart:YYYY-MM-DD overrides, staples:always, and AH snapshot',()=>{
  let records={'start:week':WEEK}
  const starterPlan=execute('set_week_plan',{week:WEEK,preset:'starter'},records)
  records=apply(records,starterPlan.changes)

  // Update pantry stock for chicken
  const pantryRes=execute('update_pantry',{week:WED,stock:{chicken:500}},records)
  assert.equal(pantryRes.changes['pantry:'+WEEK].chicken,500)
  records=apply(records,pantryRes.changes)

  // Update shopping state: mark rice bought, set oil as staple, override chicken to 2 and add extra broccoli pack via cart override
  const shopMut=execute('update_shopping_state',{
    week:WED,
    bought:{rice:true},
    staples:{oil:true},
    cartOverrides:{chicken:2,banana:1},
  },records)
  assert(shopMut.changes[`bought:${WEEK}.rice`]>0)
  assert.deepEqual(shopMut.changes['staples:always'],{oil:true})
  assert.deepEqual(shopMut.changes['cart:'+WEEK],{chicken:2,banana:1})
  records=apply(records,shopMut.changes)

  // Add AH cart snapshot for this week with 1 chicken already in AH cart
  records['feed:ah']={
    cartDate:WED,
    cart:[{sku:'wi531832',name:'AH Scharrel kipdijfilet',url:'https://www.ah.nl/producten/product/wi531832/ah-scharrel-kipdijfilet-reepjes',quantity:1,price:4.99}],
    prices:{},
  }

  const list=execute('get_shopping_list',{week:WED},records).result
  assert.equal(list.weekStart,WEEK)
  assert.equal(list.cartMatchesWeek,true)

  const chicken=list.lines.find(l=>l.productId==='chicken')
  assert.equal(chicken.have,500)
  assert.equal(chicken.hasOverride,true)
  assert.equal(chicken.targetPacks,2)
  assert.equal(chicken.inAhCart,1)
  assert.equal(chicken.deltaPacks,1)

  const rice=list.lines.find(l=>l.productId==='rice')
  assert.equal(rice.bought,true)
  assert.equal(rice.targetPacks,0)

  const oil=list.lines.find(l=>l.productId==='oil')
  assert.equal(oil.isStaple,true)
  assert.equal(oil.targetPacks,0)

  // Extra overridden item not in starter recipes appears in basket lines
  const banana=list.lines.find(l=>l.productId==='banana')
  assert.equal(banana.hasOverride,true)
  assert.equal(banana.packsNeeded,0)
  assert.equal(banana.targetPacks,1)

  // Clear one cart override and remove staple
  const cleared=execute('update_shopping_state',{
    week:WEEK,
    cartOverrides:{banana:null},
    staples:{oil:false},
    resetBought:true,
  },records)
  assert.deepEqual(cleared.changes['cart:'+WEEK],{chicken:2})
  assert.deepEqual(cleared.changes['staples:always'],{})
  assert.equal(cleared.changes[`bought:${WEEK}.rice`],0)

  // Carry over leftovers to next week
  const carry=execute('update_pantry',{week:WEEK,carryOverToNextWeek:true},records)
  assert.equal(carry.result.weekStart,NEXT_WEEK)
  assert.equal(carry.result.carriedOverFrom,WEEK)
  assert(Object.keys(carry.changes['pantry:'+NEXT_WEEK]).length>0)
})

test('food diary: log_diary, frozen snapshots, edit_diary_entry, day & week summaries',()=>{
  let records={}
  const planRes=execute('set_week_plan',{week:WEEK,preset:'starter'},records)
  records=apply(records,planRes.changes)

  // Log entire day's plan + an extra raw product
  const logged=execute('log_diary',{date:WEEK,fromPlan:true,productId:'banana',qty:120},records)
  assert.equal(logged.result.addedCount,5)
  records=apply(records,logged.changes)

  const again=execute('log_diary',{date:WEEK,fromPlan:true},records)
  assert.equal(again.result.addedCount,0)
  assert.equal(again.changes,undefined)

  // Edit a recipe's ingredients afterward — diary snapshot must stay frozen!
  const beforeDay=execute('get_diary',{date:WEEK,range:'day'},records).result
  const editRec=execute('save_recipe',{id:'honey',items:[{productId:'chicken',amount:10}]},records)
  const afterRecords=apply(records,editRec.changes)
  const afterDay=execute('get_diary',{date:WEEK,range:'day'},afterRecords).result
  assert.equal(afterDay.logged.nutrition.macros.kcal,beforeDay.logged.nutrition.macros.kcal)
  assert(afterDay.logged.nutrition.micros.potassium>0)

  // Edit entry quantity & remove entry
  const edited=execute('edit_diary_entry',{date:WEEK,index:4,qty:60},records)
  assert.equal(edited.result.totalEntries,5)
  records=apply(records,edited.changes)

  const removed=execute('edit_diary_entry',{date:WEEK,index:4,remove:true},records)
  assert.equal(removed.result.totalEntries,4)
  records=apply(records,removed.changes)

  // Week diary summary
  const weekDiary=execute('get_diary',{date:WED,range:'week',includeMicros:true},records).result
  assert.equal(weekDiary.weekStart,WEEK)
  assert.equal(weekDiary.loggedDays,1)
  assert(weekDiary.dailyAverageLogged.nutrition.macros.protein>100)

  // Clear day
  const cleared=execute('edit_diary_entry',{date:WEEK,clearDay:true},records)
  assert.deepEqual(cleared.changes['log:'+WEEK],[])
})

test('cooking session: start, shared bases, station conflict, timers, step navigation, finish',()=>{
  // Build two rice-based recipes so sharedBases detects shared rice
  let records={}
  const r1=execute('save_recipe',{
    id:'rice-pan-a',title:'Rice Pan A',slot:'Lunch',minutes:20,
    items:[['rice',100],['chicken',150]].map(([productId,amount])=>({productId,amount})),
    steps:['Cook rice in the rice cooker according to its instructions.','Pan-fry chicken for 8 min.','Pack into bowls.'],
  },records)
  records=apply(records,r1.changes)
  const r2=execute('save_recipe',{
    id:'rice-pan-b',title:'Rice Pan B',slot:'Dinner',minutes:20,
    items:[['rice',80],['chicken',150]].map(([productId,amount])=>({productId,amount})),
    steps:['Cook rice in the rice cooker according to its instructions.','Pan-fry chicken for 10 min.','Pack into bowls.'],
  },records)
  records=apply(records,r2.changes)

  // Idle check
  const idle=execute('get_cook_session',{week:WEEK},records).result
  assert.equal(idle.active,false)

  // Start session
  const started=execute('manage_cook_session',{
    action:'start',
    week:WED,
    batches:[{recipeId:'rice-pan-a',portions:4},{recipeId:'rice-pan-b',portions:3}],
  },records)
  assert.equal(started.result.weekStart,WEEK)
  assert.equal(started.result.active,true)
  assert.equal(started.result.sharedBases.length,1)
  assert.equal(started.result.sharedBases[0].base,'rice')
  assert.equal(started.result.sharedBases[0].totalGrams,640)
  records=apply(records,started.changes)

  // Complete shared rice base
  const baseDone=execute('manage_cook_session',{action:'complete_shared_base',week:WEEK,base:'rice'},records)
  assert.equal(baseDone.result.sharedBases.length,0)
  assert.equal(baseDone.result.board[0].step,1)
  assert.equal(baseDone.result.board[1].step,1)
  records=apply(records,baseDone.changes)

  // Start pan step on A -> B becomes busy on Pan
  const now=1_700_000_000_000
  const startA=execute('manage_cook_session',{action:'start_step',week:WEEK,recipeId:'rice-pan-a',now},records)
  const rowA=startA.result.board.find(r=>r.id==='rice-pan-a')
  const rowB=startA.result.board.find(r=>r.id==='rice-pan-b')
  assert.equal(rowA.active,true)
  assert.equal(rowA.timerEnd,now+8*60000)
  assert.equal(rowA.remainingSeconds,480)
  assert.equal(rowB.busy,true)
  records=apply(records,startA.changes)

  // Starting B while Pan is busy throws
  assert.throws(()=>execute('manage_cook_session',{action:'start_step',week:WEEK,recipeId:'rice-pan-b',now},records),/busy/)

  // Advance A -> releases Pan; rewind works too
  const nextA=execute('manage_cook_session',{action:'next_step',week:WEEK,recipeId:'rice-pan-a'},records)
  assert.equal(nextA.result.board.find(r=>r.id==='rice-pan-a').step,2)
  assert.equal(nextA.result.board.find(r=>r.id==='rice-pan-b').busy,false)
  records=apply(records,nextA.changes)

  const prevA=execute('manage_cook_session',{action:'previous_step',week:WEEK,recipeId:'rice-pan-a'},records)
  assert.equal(prevA.result.board.find(r=>r.id==='rice-pan-a').step,1)
  records=apply(records,prevA.changes)

  // Finish session
  const finished=execute('manage_cook_session',{action:'finish',week:WEEK},records)
  assert.equal(finished.changes['cook:'+WEEK],null)
  assert.equal(finished.result.finished,true)
})

test('preferences: get_preferences and update_preferences validation',()=>{
  let records={}
  const def=execute('get_preferences',{},records).result
  assert.equal(def.display.layout,'Grid')
  assert.equal(def.generator.budget,100)
  assert(def.overview.recipeCount>20)
  assert(def.overview.productCount>20)

  const upd=execute('update_preferences',{
    display:{layout:'List',order:'Most protein',discounts:false},
    generator:{budget:85,maxMinutes:35,kcal:2800,protein:160,minRating:3,preferred:['chicken'],excluded:['peanut']},
    startWeek:WED,
  },records)
  assert.equal(upd.changes['start:week'],WEEK)
  assert.equal(upd.changes['prefs:display'].layout,'List')
  assert.equal(upd.changes['prefs:generator'].budget,85)
  records=apply(records,upd.changes)

  const after=execute('get_preferences',{},records).result
  assert.equal(after.display.order,'Most protein')
  assert.equal(after.generator.protein,160)
  assert.equal(after.startWeek,WEEK)

  // Reject overlapping preferred/excluded
  assert.throws(()=>execute('update_preferences',{
    generator:{preferred:['chicken'],excluded:['chicken']},
  },records),/both preferred and excluded/)

  // Reject invalid date
  assert.throws(()=>execute('update_preferences',{startWeek:'2026-02-30'},records),/Invalid startWeek/)
})

test('batch preview counts unused packs and locked meal sizes survive generation',()=>{
  const records={'start:week':WEEK}
  const out=execute('schedule_recipe',{recipeId:'cottage-toast',week:NEXT_WEEK,totalPortions:1},records)
  assert.equal(out.result.remainingBasketCost,8.75)
  assert.equal(out.result.portionsCoveredByPacks,3)
  const args={week:NEXT_WEEK,locks:['banana-oats'],lockedPortions:{'banana-oats':0.5}}
  const result=execute('generate_week',args,records).result
  assert(result.found)
  assert(result.days.every(d=>d.meals.find(m=>m.id==='banana-oats').qty===0.5))
  const applied=execute('set_week_plan',{week:NEXT_WEEK,days:result.days},records)
  assert.equal(applied.result.weeklyCheckout,result.checkout)
})
