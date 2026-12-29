import {rankPairs} from './pairing.js'
import {planSupply,matchMeals,menuSnapshot,unusedPacks} from './planning.js'
import {stores,productLink,storeLabel,sameListing} from './markets.js'
import {batchCapacity,remainingMeals,cheapest,combine,dateAt,macros,monday,slots,starter,budget,sumItems,totals,week} from './model.js'
import {appliances,balance,foodName,limits,rankValue,selectRecipes,sorts,swapOffers,wholeThighs} from './library.js'
import {basketEstimate,basketLines,cartDraft,sku} from './basket.js'
import {generate} from './generator.js'
import {batchBook,chickenIds,prepSummary,chickenView,completeChicken,cookSession} from './batch.js'
import {cookingBoard,sharedBases,workflow} from './cook.js'
import {validRecord} from './validate.js'
import {itemPath} from './ah.js'
import originals from './public/recipes.json' with {type:'json'}
import {withValues,recipeBook,valueWeek} from './value.js'
const baseRecipesList=withValues(originals)
import baseProductsList from './public/products.json' with {type:'json'}
import baseAlternativesList from './public/alternatives.json' with {type:'json'}
import microsData from './public/micros.json' with {type:'json'}

const ID_RE=/^[a-z0-9][a-z0-9-]{0,62}$/
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/
const WEEKDAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const DEFAULT_LIMIT=20
const MAX_LIMIT=50

const MACRO_KEYS=Object.keys(macros)
const MICRO_ONLY_FIELDS=Object.fromEntries(
  Object.entries(microsData.fields).filter(([k])=>!Object.hasOwn(macros,k))
)
const MICRO_KEYS=Object.keys(MICRO_ONLY_FIELDS)
const ALL_NUTRIENT_META={...macros,...MICRO_ONLY_FIELDS}
// Deduplicate fields shared with macros (e.g. fiber) so totals() never double-counts.
const MICROS_FOR_TOTALS={...microsData,fields:MICRO_ONLY_FIELDS}

const BASE_RECIPES=Object.freeze(
  Object.fromEntries(baseRecipesList.map(r=>[r.id,Object.freeze({...r,image:r.image??`${r.id}.jpg`})]))
)
const BASE_PRODUCTS=Object.freeze(
  Object.fromEntries([...baseProductsList,...baseAlternativesList].map(p=>[p.id,Object.freeze(p)]))
)

const DEFAULT_DISPLAY_PREFS={layout:'Grid',order:'Default',discounts:true}
const DEFAULT_GENERATOR_PREFS={budget:100,batchChicken:false,useValue:true,maxMinutes:60,kcal:3000,protein:150,minRating:0,preferred:[],excluded:[]}

const round=(n,d=2)=>Number.isFinite(n)?Math.round(n*10**d)/10**d:null
const money=n=>round(n,2)
const isPlainObject=v=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v)
const isId=v=>typeof v==='string'&&ID_RE.test(v)&&v!=='constructor'&&v!=='prototype'

function assert(cond,msg){
  if(!cond)throw new Error(msg)
}

function assertDate(value,label='date'){
  assert(typeof value==='string'&&DATE_RE.test(value)&&dateAt(value,0)===value,`Invalid ${label}: ${value}`)
  return value
}

const localToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(new Date())

function resolveDate(value,label='date'){
  return value==null?localToday():assertDate(value,label)
}

function resolveWeek(value){
  return monday(resolveDate(value,'week'))
}

function clampLimit(limit,fallback=DEFAULT_LIMIT){
  if(limit==null)return fallback
  assert(Number.isInteger(limit)&&limit>=1&&limit<=MAX_LIMIT,`limit must be an integer between 1 and ${MAX_LIMIT}`)
  return limit
}

function clampOffset(offset){
  if(offset==null)return 0
  assert(Number.isInteger(offset)&&offset>=0,'offset must be a non-negative integer')
  return offset
}

function safeImage(image){
  if(!image||typeof image!=='string')return {hasImage:false,image:null,imageType:null}
  if(image.startsWith('data:'))return {hasImage:true,image:null,imageType:'custom'}
  return {hasImage:true,image,imageType:'asset'}
}

function slugify(text,existing){
  const base=String(text||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50)||'item'
  if(!Object.hasOwn(existing,base)&&isId(base))return base
  for(let i=2;i<10000;i++){
    const candidate=`${base.slice(0,56)}-${i}`
    if(!Object.hasOwn(existing,candidate)&&isId(candidate))return candidate
  }
  throw new Error('Could not generate unique id')
}

function validCartOverride(key,value){
  if(!DATE_RE.test(key)||dateAt(key,0)!==key||monday(key)!==key)return false
  if(!isPlainObject(value))return false
  return Object.entries(value).every(([k,v])=>isId(k)&&Number.isInteger(v)&&v>=0&&v<=99)
}

function validStaplesAlways(key,value){
  if(key!=='always'||!isPlainObject(value))return false
  return Object.entries(value).every(([k,v])=>isId(k)&&v===true)
}

function validateChanges(changes){
  for(const [id,value] of Object.entries(changes)){
    const idx=id.indexOf(':')
    assert(idx>0,`Invalid record key: ${id}`)
    const type=id.slice(0,idx),key=id.slice(idx+1)
    if(type==='cart'){
      assert(validCartOverride(key,value),`Invalid cart override record: ${id}`)
    }else if(type==='staples'){
      assert(validStaplesAlways(key,value),`Invalid staples record: ${id}`)
    }
    assert(validRecord({id,value}),`Invalid record: ${id}`)
  }
  return changes
}

function buildState(rawRecords){
  const records=isPlainObject(rawRecords)?rawRecords:{}
  const products={...BASE_PRODUCTS}
  const recipes={...BASE_RECIPES}
  const customProducts=new Set()
  const customRecipes=new Set()
  const ratings={}
  const hearts={}
  const legacyStock={}

  for(const [key,val] of Object.entries(records)){
    const sep=key.indexOf(':')
    if(sep<=0)continue
    const type=key.slice(0,sep),id=key.slice(sep+1)
    switch(type){
      case 'product':
        if(isId(id)&&isPlainObject(val)&&val.id===id){products[id]=val;customProducts.add(id)}
        break
      case 'recipe':
        if(isId(id)&&isPlainObject(val)&&val.id===id){recipes[id]=val;customRecipes.add(id)}
        break
      case 'rating':
        if(isId(id)&&Number.isInteger(val)&&val>=0&&val<=5)ratings[id]=val
        break
      case 'heart':
        if(isId(id)&&typeof val==='boolean')hearts[id]=val
        break
      case 'stock':
        if(isId(id)&&Number.isFinite(val)&&val>=0)legacyStock[id]=val
        break
    }
  }

  // Drop recipes whose ingredients are missing from catalog, matching app.js.
  for(const [id,r] of Object.entries(recipes)){
    if(!Array.isArray(r.items)||r.items.some(([k])=>!Object.hasOwn(products,k)))delete recipes[id]
  }

  // Apply live AH feed prices for non-overridden products, matching app.js.
  const feed=isPlainObject(records['feed:ah'])?records['feed:ah']:null
  const feedPrices=feed&&isPlainObject(feed.prices)?feed.prices:null
  if(feedPrices){
    for(const p of Object.values(products)){
      const code=sku(p)
      const price=code?feedPrices[code]:null
      if(Number.isFinite(price)&&price>0&&!customProducts.has(p.id)){
        products[p.id]={...p,price,date:feed.priceDates?.[code]||p.date,livePrice:true}
      }
    }
  }

  const infoCache=new WeakMap()
  function info(items,pantry){
    if(pantry)return totals(items,products,MICROS_FOR_TOTALS,pantry)
    if(!infoCache.has(items))infoCache.set(items,totals(items,products,MICROS_FOR_TOTALS))
    return infoCache.get(items)
  }

  const startWeek=typeof records['start:week']==='string'&&DATE_RE.test(records['start:week'])?records['start:week']:null
  const fallbackStartWeek=week(startWeek||localToday())

  function getPlan(d){
    const key='plan:'+d
    let list
    if(Object.hasOwn(records,key)&&Array.isArray(records[key])){
      list=records[key]
    }else if(fallbackStartWeek.includes(d)){
      list=(startWeek?starter:budget)(week(d).indexOf(d))
    }else{
      list=[]
    }
    return list.filter(x=>isPlainObject(x)&&Object.hasOwn(recipes,x.id)&&Number.isFinite(x.qty)&&x.qty>0)
  }

  function hasExplicitPlan(d){
    return Object.hasOwn(records,'plan:'+d)&&Array.isArray(records['plan:'+d])
  }

  function getStock(weekStart){
    const pantry=records['pantry:'+weekStart]
    return {...legacyStock,...(isPlainObject(pantry)?pantry:{})}
  }

  function getLog(d){
    const list=records['log:'+d]
    return Array.isArray(list)?list:[]
  }

  function getCartOverrides(weekStart){
    const raw=records['cart:'+weekStart]
    if(!isPlainObject(raw))return {}
    const out={}
    for(const [k,v] of Object.entries(raw)){
      if(isId(k)&&Number.isInteger(v)&&v>=0&&v<=99)out[k]=v
    }
    return out
  }

  function getStaples(){
    const raw=records['staples:always']
    if(!isPlainObject(raw))return {}
    const out={}
    for(const [k,v] of Object.entries(raw)){
      if(isId(k)&&v===true)out[k]=true
    }
    return out
  }

  function getBought(weekStart,productId){
    const v=records[`bought:${weekStart}.${productId}`]
    return Number.isFinite(v)&&v>=0?v:0
  }

  function getDisplayPrefs(){
    const raw=records['prefs:display']
    return isPlainObject(raw)?{...DEFAULT_DISPLAY_PREFS,...raw}:{...DEFAULT_DISPLAY_PREFS}
  }

  function getGeneratorPrefs(){
    const raw=records['prefs:generator']
    return isPlainObject(raw)?{
      ...DEFAULT_GENERATOR_PREFS,
      ...raw,
      preferred:Array.isArray(raw.preferred)?[...raw.preferred]:[],
      excluded:Array.isArray(raw.excluded)?[...raw.excluded]:[],
    }:{...DEFAULT_GENERATOR_PREFS,preferred:[],excluded:[]}
  }

  function getCook(weekStart){
    const raw=records['cook:'+weekStart]
    return isPlainObject(raw)&&Array.isArray(raw.batches)&&isPlainObject(raw.recipes)&&isPlainObject(raw.progress)?raw:null
  }

  function rated(id){return ratings[id]||0}
  function saved(id){return Boolean(hearts[id])}

  return {
    records,products,recipes,customProducts,customRecipes,ratings,hearts,feed,startWeek,
    info,getPlan,hasExplicitPlan,getStock,getLog,getCartOverrides,getStaples,getBought,
    getDisplayPrefs,getGeneratorPrefs,getCook,rated,saved,
  }
}

function formatNutrition(t,{includeMicros=true,divisor=1}={}){
  const totalFoods=t.lines.length
  const scale=v=>v==null?null:round(v/divisor,2)
  const macrosOut={}
  const missing={}
  let macroComplete=0

  for(const k of MACRO_KEYS){
    const missList=t.missing[k]?[...new Set(t.missing[k])]:[]
    macrosOut[k]=t.n[k]==null?null:(k==='kcal'?round(t.n[k]/divisor,1):scale(t.n[k]))
    if(missList.length){
      missing[k]={covered:Math.max(0,totalFoods-missList.length),total:totalFoods,foods:missList}
    }else{
      macroComplete++
    }
  }

  const result={
    foodCount:totalFoods,
    macros:macrosOut,
    coverage:{macros:{complete:macroComplete,total:MACRO_KEYS.length}},
  }

  if(includeMicros){
    const microsOut={}
    let microComplete=0
    for(const k of MICRO_KEYS){
      const missList=t.missing[k]?[...new Set(t.missing[k])]:[]
      microsOut[k]=scale(t.n[k])
      if(missList.length){
        missing[k]={covered:Math.max(0,totalFoods-missList.length),total:totalFoods,foods:missList}
      }else{
        microComplete++
      }
    }
    result.micros=microsOut
    result.coverage.micros={complete:microComplete,total:MICRO_KEYS.length}
  }

  result.missing=missing
  return result
}

function intake(list){
  const n={},partialCounts={}
  let foodCount=0,cost=0
  for(const x of list){
    for(const [k,v] of Object.entries(x.n||{}))n[k]=(n[k]||0)+v*x.qty
    for(const [k,v] of Object.entries(x.partial||{}))partialCounts[k]=(partialCounts[k]||0)+v
    foodCount+=x.count||0
    cost+=(x.cost||0)*x.qty
  }
  return {n,partialCounts,foodCount,cost}
}

function formatIntakeNutrition(agg,{includeMicros=true,divisor=1}={}){
  const totalFoods=agg.foodCount
  const macrosOut={}
  const missing={}
  let macroComplete=0

  for(const k of MACRO_KEYS){
    const missCount=agg.partialCounts[k]||0
    macrosOut[k]=agg.n[k]==null?null:(k==='kcal'?round(agg.n[k]/divisor,1):round(agg.n[k]/divisor,2))
    if(missCount>0){
      missing[k]={covered:Math.max(0,totalFoods-missCount),total:totalFoods,missingCount:missCount}
    }else if(totalFoods>0){
      macroComplete++
    }
  }

  const out={
    foodCount:totalFoods,
    macros:macrosOut,
    coverage:{macros:{complete:macroComplete,total:MACRO_KEYS.length}},
  }

  if(includeMicros){
    const microsOut={}
    let microComplete=0
    for(const k of MICRO_KEYS){
      const missCount=agg.partialCounts[k]||0
      microsOut[k]=agg.n[k]==null?null:round(agg.n[k]/divisor,2)
      if(missCount>0){
        missing[k]={covered:Math.max(0,totalFoods-missCount),total:totalFoods,missingCount:missCount}
      }else if(totalFoods>0){
        microComplete++
      }
    }
    out.micros=microsOut
    out.coverage.micros={complete:microComplete,total:MICRO_KEYS.length}
  }

  out.missing=missing
  return out
}

function makeSnapshot(state,item,isFood){
  const src=isFood?state.products[item.id]:state.recipes[item.id]
  assert(src,`${isFood?'Product':'Recipe'} not found: ${item.id}`)
  const t=state.info(isFood?[[item.id,1]]:src.items)
  return {
    ...(!isFood&&{recipeId:item.id}),
    title:isFood?src.name:src.title,
    qty:item.qty,
    unit:isFood?src.unit:'portions',
    cost:t.cost,
    n:t.n,
    count:t.lines.length,
    partial:Object.fromEntries(Object.entries(t.missing).map(([k,v])=>[k,v.length])),
  }
}

function formatLine(l){
  return {
    productId:l.p.id,
    name:l.p.name,
    foodName:foodName(l.p),
    unit:l.p.unit,
    needed:round(l.q,2),
    have:round(l.have,2),
    packs:l.packs,
    packSize:l.p.size,
    packPrice:money(l.p.price),
    usedCost:money(l.used),
    packCost:money(l.packs*l.p.price),
    left:round(l.left,2),
  }
}

function summarizeProduct(state,p){
  return {
    id:p.id,
    foodName:foodName(p),
    name:p.name,
    generic:p.generic||null,
    unit:p.unit,
    size:p.size,
    price:money(p.price),
    pricePer100:p.size>0?money(p.price*100/p.size):null,
    sku:sku(p)||null,
    url:p.url||'',
    ...(p.retailer?{retailer:p.retailer,listing:p.listing,barcode:p.barcode,observed:p.observed,discount:p.discount,link:productLink(p)}:{}),
    source:p.source||null,
    date:p.date||null,
    isCustom:state.customProducts.has(p.id),
    livePrice:Boolean(p.livePrice),
    kcal:p.n?.kcal??null,
    protein:p.n?.protein??null,
    carbs:p.n?.carbs??null,
    fat:p.n?.fat??null,
    fiber:p.n?.fiber??null,
  }
}

function buildWeekSummary(state,weekStart,{includeNutrition=true,includeMicros=false}={}){
  const dates=week(weekStart)
  const stock=state.getStock(weekStart)
  let anyExplicit=false
  const days=dates.map((d,i)=>{
    if(state.hasExplicitPlan(d))anyExplicit=true
    const meals=state.getPlan(d)
    const t=state.info(combine(meals,state.recipes))
    return {
      date:d,
      weekday:WEEKDAYS[i],
      meals:meals.map((m,index)=>({
        index,
        id:m.id,
        title:state.recipes[m.id].title,
        slot:state.recipes[m.id].slot,
        qty:m.qty,
        minutes:state.recipes[m.id].minutes,
      })),
      cost:money(t.cost),
      kcal:t.n.kcal==null?null:round(t.n.kcal,1),
      protein:t.n.protein==null?null:round(t.n.protein,1),
      carbs:t.n.carbs==null?null:round(t.n.carbs,1),
      fat:t.n.fat==null?null:round(t.n.fat,1),
    }
  })
  const allMeals=dates.flatMap(d=>state.getPlan(d))
  const weekly=state.info(combine(allMeals,state.recipes),stock)
  const batches=sumItems(allMeals.map(m=>[m.id,m.qty])).map(([id,totalPortions])=>({
    id,
    title:state.recipes[id].title,
    slot:state.recipes[id].slot,
    totalPortions:round(totalPortions,2),
    batchCost:money(state.info(state.recipes[id].items).cost*totalPortions),
  }))

  const out={
    weekStart:dates[0],
    weekEnd:dates[6],
    isDefaultStarter:!anyExplicit&&allMeals.length>0,
    days,
    batches,
    weeklyCost:money(weekly.cost),
    weeklyCheckout:money(weekly.checkout),
    dailyAverage:{
      cost:money(weekly.cost/7),
      kcal:weekly.n.kcal==null?null:round(weekly.n.kcal/7,1),
      protein:weekly.n.protein==null?null:round(weekly.n.protein/7,1),
      carbs:weekly.n.carbs==null?null:round(weekly.n.carbs/7,1),
      fat:weekly.n.fat==null?null:round(weekly.n.fat/7,1),
      fiber:weekly.n.fiber==null?null:round(weekly.n.fiber/7,1),
    },
  }
  if(includeNutrition){
    out.nutrition={
      weekly:formatNutrition(weekly,{includeMicros}),
      dailyAverage:formatNutrition(weekly,{includeMicros,divisor:7}),
    }
  }
  return out
}

function buildCookBoardView(state,weekStart,session,now=Date.now()){
  const rows=cookingBoard(session.recipes,session.batches,session.progress)
  const chicken=chickenView(session)
  const ready=(!chicken||chicken.done)&&rows.every(r=>!r.current)
  const bases=sharedBases(rows).map(([base,group])=>{
    const recipes=group.map(r=>({
      id:r.id,
      title:session.recipes[r.id].title,
      grams:round(r.q*r.items.find(([k])=>k===base)[1],2),
    }))
    return {
      base,
      totalGrams:round(recipes.reduce((s,x)=>s+x.grams,0),2),
      recipes,
    }
  })
  const board=rows.map(r=>{
    const rec=session.recipes[r.id]
    const remainingSeconds=r.active&&r.timer?Math.max(0,Math.ceil((r.timer-now)/1000)):null
    return {
      id:r.id,
      title:rec.title,
      portions:r.q,
      step:r.step,
      totalSteps:r.steps.length,
      done:!r.current,
      active:Boolean(r.active),
      waitingForChicken:Boolean(chicken&&!chicken.done&&session.chicken.ids.includes(r.id)),
      busy:Boolean(r.busy),
      station:r.current?.station||null,
      currentStep:r.current?.text||null,
      minutes:r.current?.minutes??null,
      timerEnd:r.timer||0,
      remainingSeconds,
      keep:rec.keep,
      ingredients:r.items.map(([k,v])=>({
        productId:k,
        name:state.products[k]?.name||k,
        amount:round(v*r.q,2),
        unit:state.products[k]?.unit||'g',
      })),
    }
  })
  return {weekStart,active:true,readyToPack:ready,sharedBases:bases,chicken,board}
}

function formatRecipeSummary(state,r,t,sort='Default'){
  const img=safeImage(r.image)
  const out={
    id:r.id,
    title:r.title,
    slot:r.slot,
    minutes:r.minutes,
    cost:money(t.cost),
    ...(r.original?{originalId:r.original}:state.recipes['value-'+r.id]?.original===r.id?{budgetId:'value-'+r.id}:{}),
    balanceScore:balance(t),
    rating:state.rated(r.id),
    saved:state.saved(r.id),
    isCustom:state.customRecipes.has(r.id),
    ingredientCount:r.items.length,
    hasImage:img.hasImage,
    kcal:t.n.kcal==null?null:round(t.n.kcal,1),
    protein:t.n.protein==null?null:round(t.n.protein,1),
    carbs:t.n.carbs==null?null:round(t.n.carbs,1),
    fat:t.n.fat==null?null:round(t.n.fat,1),
    fiber:t.n.fiber==null?null:round(t.n.fiber,1),
    missingMacros:MACRO_KEYS.filter(k=>Boolean(t.missing[k]?.length)),
  }
  if(sort!=='Default'&&sort!=='Newest'){
    const rv=rankValue(sort,r,t,state.rated)
    out.rankValue=rv==null?null:round(rv,2)
  }
  return out
}

function assertPositiveNumber(v,label,max=1e7){
  assert(Number.isFinite(v)&&v>0&&v<=max,`${label} must be a positive number <= ${max}`)
  return v
}

function assertNonNegativeNumber(v,label,max=1e7){
  assert(Number.isFinite(v)&&v>=0&&v<=max,`${label} must be a non-negative number <= ${max}`)
  return v
}

function normalizeMealsInput(state,meals){
  assert(Array.isArray(meals)&&meals.length<500,'meals must be an array with fewer than 500 entries')
  return meals.map((m,i)=>{
    assert(isPlainObject(m),`meals[${i}] must be an object`)
    const id=m.id??m.recipeId
    assert(typeof id==='string'&&Object.hasOwn(state.recipes,id),`Recipe not found: ${id}`)
    const qty=m.qty??1
    assertPositiveNumber(qty,`meals[${i}].qty`,1000)
    return {id,qty}
  })
}

const TOOL_SPECS=[
  {
    name:'list_menus',
    description:'List saved weekly menus, with current prices and stock for the destination week.',
    annotations:{readOnlyHint:true},
    inputSchema:{type:'object',properties:{week:{type:'string'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:50}}},
    run(args,state){
      const start=resolveWeek(args.week),stock=state.getStock(start)
      const list=Object.entries(state.records).filter(([id,m])=>id.startsWith('menu:')&&m)
        .sort(([a],[b])=>a.localeCompare(b))
      const offset=args.offset??0
      assert(Number.isSafeInteger(offset)&&offset>=0,'Invalid offset')
      const menus=list.slice(offset,offset+clampLimit(args.limit)).map(([key,m])=>{
        const meals=m.days.flat(),missing=meals.filter(x=>!Object.hasOwn(state.recipes,x.id)).map(x=>x.id)
        return {id:key.slice(5),name:m.name,days:m.days,missing,checkout:missing.length?null:state.info(combine(meals,state.recipes),stock).checkout}
      })
      return {result:{weekStart:start,total:list.length,menus}}
    },
  },
  {
    name:'manage_menu',
    description:'Save a week as a named reusable menu, update its meals from a week, rename or delete it. Supply a new lowercase slug for save. Apply via set_week_plan with menuId.',
    annotations:{readOnlyHint:false},
    inputSchema:{type:'object',required:['action','id'],properties:{
      action:{enum:['save','update','rename','delete']},id:{type:'string'},name:{type:'string',maxLength:60},week:{type:'string'}
    }},
    run({action,id,name,week:source},state){
      assert(isId(id)&&['save','update','rename','delete'].includes(action),'Invalid menu action or ID')
      const key='menu:'+id,old=state.records[key]
      assert(action==='save'?!old:!!old,old?'Menu already exists':'Menu missing')
      if(action==='delete')return {result:{deleted:id},changes:{[key]:null}}
      const title=action==='update'?old.name:name?.trim()
      assert(typeof title==='string'&&title.length&&title.length<=60,'Use a menu name up to 60 characters')
      assert(!Object.entries(state.records).some(([k,m])=>k!==key&&k.startsWith('menu:')&&m?.name.toLowerCase()===title.toLowerCase()),'Name already used')
      const days=action==='rename'?old.days:week(resolveWeek(source)).map(state.getPlan)
      assert(days.some(d=>d.length),'No meals planned')
      const menu=menuSnapshot(title,days)
      return {result:{id,...menu},changes:validateChanges({[key]:menu})}
    },
  },
  {
    name:'suggest_meals',
    description:'Use pairWith (recipe ID) or pairWeek for complementary meals with shared prep and different flavours. Otherwise rank meals using remaining groceries after reservations, showing extra basket cost, added packs and uncovered products. Optionally replace a planned meal using date and zero-based index.',
    annotations:{readOnlyHint:true},
    inputSchema:{type:'object',properties:{pairWith:{type:'string'},pairWeek:{type:'boolean'},useValue:{type:'boolean'},date:{type:'string'},index:{type:'integer',minimum:0},ingredient:{type:'string'},slot:{enum:slots},qty:{type:'number',exclusiveMinimum:0,maximum:100},limit:{type:'integer',minimum:1,maximum:50}}},
    run(args,state){
      const date=resolveDate(args.date),dates=week(date),start=dates[0],stock=state.getStock(start)
      const old=state.getPlan(date)[args.index]
      if(args.index!==undefined)assert(Number.isInteger(args.index)&&old,'Meal not found')
      const qty=assertPositiveNumber(args.qty??old?.qty??1,'qty',100)
      const slot=args.slot??state.recipes[old?.id]?.slot
      if(slot)assert(slots.includes(slot),'Invalid slot')
      const planned=dates.flatMap(d=>state.getPlan(d).filter((_,i)=>!(d===date&&i===args.index)))
      const available=planSupply({products:state.products,stock,
        needed:combine(planned,state.recipes),
        released:old?combine([old],state.recipes):[],
        cart:dates.includes(state.feed?.cartWeek||state.feed?.cartDate)?state.feed.cart:[],
        overrides:state.getCartOverrides(start),always:state.getStaples(),bought:id=>state.getBought(start,id)})
      const prefs=state.getGeneratorPrefs()
      const anchor=args.pairWith===undefined?undefined:state.recipes[args.pairWith]
      if(args.pairWith!==undefined)assert(typeof args.pairWith==='string'&&Object.hasOwn(state.recipes,args.pairWith),'Unknown anchor recipe')
      const useValue=anchor&&(anchor.original||state.recipes['value-'+anchor.id])?!!anchor.original:prefs.budget<100&&prefs.useValue!==false
      const recipes=Object.values(recipeBook(state.recipes,args.useValue??useValue)).filter(r=>!slot||slot===r.slot)
      if(anchor||args.pairWeek){
        const list=recipes.filter(r=>!args.ingredient||r.items.some(([id])=>id===args.ingredient)).map(r=>[r,state.info(r.items)])
        const pairs=rankPairs({list,anchor,omit:old?.id,products:state.products,planned:planned.map(m=>state.recipes[m.id]),prefs,rated:state.rated,saved:state.saved})
        const suggestions=pairs.slice(0,clampLimit(args.limit)).map(({r,reason})=>{
          const {credit,delta,...fit}=available.estimate(r.items,qty)
          return {id:r.id,title:r.title,reason,...fit,delta,basket:money(available.total+delta)}
        })
        return {result:{date,qty,suggestions}}
      }
      const matches=matchMeals(available,recipes,{qty,ingredient:args.ingredient,omit:old?.id,excluded:state.getGeneratorPrefs().excluded})
      const suggestions=matches.slice(0,clampLimit(args.limit)).map(({credit,delta,...x})=>({...x,title:state.recipes[x.id].title,delta,basket:money(available.total+delta)}))
      return {result:{date,qty,suggestions}}
    }
  },


  {
    name:'search_recipes',
    description:'Search, filter, and rank recipes by text, meal slot, saved status, equipment, ingredients, cost, time, nutrition limits, pantry availability, or dynamic sort order (including nutrient rankings). Returns compact paginated summaries.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        useValue:{type:'boolean',description:'Show budget editions in place of originals. Saved includes both.'},
        query:{type:'string',description:'Free-text search over title, slot, and ingredient names.'},
        slot:{type:'string',enum:['All',...slots,'Saved'],description:'Filter by meal slot or Saved favorites (default All).'},
        sort:{type:'string',enum:sorts,description:'Sort order from library sorts (includes nutrient rankings).'},
        filters:{
          type:'object',
          description:'Optional numeric, equipment, stock, and ingredient filters.',
          properties:{
            minutes:{type:'number',description:limits.minutes},
            price:{type:'number',description:limits.price},
            protein:{type:'number',description:limits.protein},
            fiber:{type:'number',description:limits.fiber},
            minKcal:{type:'number',description:limits.minKcal},
            maxKcal:{type:'number',description:limits.maxKcal},
            ingredients:{type:'integer',description:limits.ingredients},
            rating:{type:'integer',minimum:1,maximum:5,description:limits.rating},
            appliance:{type:'string',enum:Object.keys(appliances),description:'Required cooking equipment.'},
            inStock:{type:'boolean',description:'Only recipes fully covered by pantry stock.'},
            include:{type:'array',items:{type:'string'},description:'Product or generic food IDs that must appear.'},
            exclude:{type:'array',items:{type:'string'},description:'Product or generic food IDs to exclude.'},
          },
        },
        week:{type:'string',description:'YYYY-MM-DD date in the target week (used when filters.inStock is true).'},
        limit:{type:'integer',minimum:1,maximum:MAX_LIMIT,description:`Max results to return (default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}).`},
        offset:{type:'integer',minimum:0,description:'Pagination offset (default 0).'},
      },
    },
    run(args,state){
      const slot=args.slot??'All'
      assert(['All',...slots,'Saved'].includes(slot),`Invalid slot: ${slot}`)
      const sort=args.sort??'Default'
      assert(sorts.includes(sort),`Invalid sort: ${sort}. Valid sorts: ${sorts.join(', ')}`)
      const query=args.query??''
      assert(typeof query==='string','query must be a string')
      const f=args.filters??{}
      assert(isPlainObject(f),'filters must be an object')
      if(f.appliance!=null)assert(Object.hasOwn(appliances,f.appliance),`Invalid appliance: ${f.appliance}`)
      const limit=clampLimit(args.limit)
      const offset=clampOffset(args.offset)
      const stock=f.inStock?state.getStock(resolveWeek(args.week)):null

      const prefs=state.getGeneratorPrefs()
      const matched=selectRecipes({
        recipes:slot==='Saved'?state.recipes:recipeBook(state.recipes,args.useValue??(prefs.budget<100&&prefs.useValue!==false)),
        products:state.products,
        info:items=>stock?state.info(items,stock):state.info(items),
        rated:state.rated,
        saved:state.saved,
        filters:f,
        slot,
        query,
        sort,
      })
      const page=matched.slice(offset,offset+limit).map(([r,t])=>formatRecipeSummary(state,r,t,sort))
      return {result:{total:matched.length,limit,offset,slot,sort,recipes:page}}
    },
  },
  {
    name:'get_recipe',
    description:'Get full details for one recipe: scaled batch ingredients, pack checkout cost with pantry stock, steps with checkmarks, storage guidance, rating/saved status, and per-portion + batch nutrition (macros and micronutrients with coverage and missing foods).',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      required:['id'],
      properties:{
        id:{type:'string',description:'Recipe ID.'},
        portions:{type:'number',exclusiveMinimum:0,maximum:100,description:'Number of portions to scale (default 1).'},
        week:{type:'string',description:'YYYY-MM-DD date in the week whose pantry stock should be used for pack calculations.'},
        includeMicros:{type:'boolean',description:'Include full micronutrient breakdown with coverage and missing foods (default true).'},
      },
    },
    run(args,state){
      const id=args.id
      assert(typeof id==='string'&&Object.hasOwn(state.recipes,id),`Recipe not found: ${id}`)
      const portions=args.portions??1
      assertPositiveNumber(portions,'portions',100)
      const includeMicros=args.includeMicros??true
      const weekStart=resolveWeek(args.week)
      const stock=state.getStock(weekStart)
      const r=state.recipes[id]
      const single=state.info(r.items)
      const scaledItems=r.items.map(([k,v])=>[k,v*portions])
      const batch=state.info(scaledItems,stock)
      const img=safeImage(r.image)

      return {
        result:{
          id:r.id,
          title:r.title,
          slot:r.slot,
          minutes:r.minutes,
          keep:r.keep||'',
          ...(r.original?{originalId:r.original}:state.recipes['value-'+r.id]?.original===r.id?{budgetId:'value-'+r.id}:{}),
          rating:state.rated(r.id),
          saved:state.saved(r.id),
          isCustom:state.customRecipes.has(r.id),
          ...img,
          weekStart,
          portions:round(portions,2),
          balanceScore:balance(single),
          costPerPortion:money(single.cost),
          batchCost:money(batch.cost),
          batchCheckout:money(batch.checkout),
          ingredients:batch.lines.map(formatLine),
          steps:r.steps.map((text,index)=>({
            index,
            text,
            done:Boolean(state.records[`step:${r.id}.${index}`]),
          })),
          nutrition:{
            perPortion:formatNutrition(single,{includeMicros}),
            batch:formatNutrition(batch,{includeMicros}),
          },
        },
      }
    },
  },
  {
    name:'analyze_nutrition',
    description:'Compute complete nutrition (macros + micronutrients with coverage and missing foods) and ingredient/pack costs for any combination of recipes (with portion counts) and/or raw products (with g/ml amounts), optionally divided by days or servings.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        meals:{
          type:'array',
          description:'Recipes to include.',
          items:{
            type:'object',
            required:['recipeId'],
            properties:{
              recipeId:{type:'string'},
              qty:{type:'number',exclusiveMinimum:0,maximum:1000,description:'Portions (default 1).'},
            },
          },
        },
        items:{
          type:'array',
          description:'Raw product quantities to include.',
          items:{
            type:'object',
            required:['productId','amount'],
            properties:{
              productId:{type:'string'},
              amount:{type:'number',exclusiveMinimum:0,maximum:1e7,description:'Amount in product unit (g or ml).'},
            },
          },
        },
        week:{type:'string',description:'Optional YYYY-MM-DD week for pantry-adjusted pack checkout.'},
        divisor:{type:'number',exclusiveMinimum:0,maximum:1000,description:'Divide totals by this number (e.g. 7 for daily average; default 1).'},
        includeMicros:{type:'boolean',description:'Include micronutrients with coverage and missing foods (default true).'},
      },
    },
    run(args,state){
      const rawItems=[]
      if(args.meals!=null){
        const meals=normalizeMealsInput(state,args.meals)
        rawItems.push(...combine(meals,state.recipes))
      }
      if(args.items!=null){
        assert(Array.isArray(args.items)&&args.items.length<1000,'items must be an array')
        for(const [i,entry] of args.items.entries()){
          assert(isPlainObject(entry),`items[${i}] must be an object`)
          assert(typeof entry.productId==='string'&&Object.hasOwn(state.products,entry.productId),`Product not found: ${entry.productId}`)
          assertPositiveNumber(entry.amount,`items[${i}].amount`)
          rawItems.push([entry.productId,entry.amount])
        }
      }
      assert(rawItems.length>0,'Provide at least one meal or item to analyze')
      const divisor=args.divisor??1
      assertPositiveNumber(divisor,'divisor',1000)
      const includeMicros=args.includeMicros??true
      const stock=args.week!=null?state.getStock(resolveWeek(args.week)):{}
      const t=state.info(rawItems,stock)
      const res={
        cost:money(t.cost),
        checkout:money(t.checkout),
        divisor,
        nutrition:formatNutrition(t,{includeMicros}),
        lines:t.lines.map(formatLine),
      }
      if(divisor!==1){
        res.perUnit={
          cost:money(t.cost/divisor),
          nutrition:formatNutrition(t,{includeMicros,divisor}),
        }
      }
      return {result:res}
    },
  },
  {
    name:'search_products',
    description:'Search and paginate products (catalog, alternative packs, and custom overrides) with live AH feed prices, unit costs, and macros.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        query:{type:'string',description:'Search over product ID, generic ID, name, food name, or URL.'},
        generic:{type:'string',description:'Filter to products belonging to a generic food group (e.g. chicken, rice).'},
        unit:{type:'string',enum:['g','ml'],description:'Filter by product unit.'},
        customOnly:{type:'boolean',description:'Only return custom or user-edited products.'},
        limit:{type:'integer',minimum:1,maximum:MAX_LIMIT,description:`Max results (default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}).`},
        offset:{type:'integer',minimum:0,description:'Pagination offset (default 0).'},
      },
    },
    run(args,state){
      const q=(args.query??'').trim().toLowerCase()
      const generic=args.generic?.trim().toLowerCase()
      const unit=args.unit
      if(unit!=null)assert(unit==='g'||unit==='ml',`Invalid unit: ${unit}`)
      const customOnly=Boolean(args.customOnly)
      const limit=clampLimit(args.limit)
      const offset=clampOffset(args.offset)

      const matched=Object.values(state.products).filter(p=>{
        if(customOnly&&!state.customProducts.has(p.id))return false
        if(unit&&p.unit!==unit)return false
        if(generic&&(p.generic||p.id).toLowerCase()!==generic)return false
        if(q){
          const hay=[p.id,p.generic||'',foodName(p),p.name,p.url||'',p.barcode||'',storeLabel(p.retailer)].join(' ').toLowerCase()
          if(!q.split(/\s+/).every(w=>hay.includes(w)))return false
        }
        return true
      }).sort((a,b)=>a.name.localeCompare(b.name))

      return {
        result:{
          total:matched.length,
          limit,
          offset,
          products:matched.slice(offset,offset+limit).map(p=>summarizeProduct(state,p)),
        },
      }
    },
  },
  {
    name:'get_product',
    description:'Inspect one product in detail: pack size, price per pack and per 100 g/ml, AH SKU/URL, USDA generic match, per-100 nutrition (macros + micros with coverage and missing), pack variants, and recipes using it.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      required:['id'],
      properties:{
        id:{type:'string',description:'Product ID.'},
        includeMicros:{type:'boolean',description:'Include per-100 micronutrients (default true).'},
      },
    },
    run(args,state){
      const id=args.id
      assert(typeof id==='string'&&Object.hasOwn(state.products,id),`Product not found: ${id}`)
      const p=state.products[id]
      const includeMicros=args.includeMicros??true
      const genericKey=p.generic??p.id
      const microMatch=microsData.foods[genericKey]||null
      const per100=state.info([[id,100]])
      const variants=Object.values(state.products)
        .filter(x=>x.id!==id&&(x.generic||x.id)===genericKey)
        .map(x=>summarizeProduct(state,x))
      const usedInRecipes=Object.values(state.recipes)
        .filter(r=>r.items.some(([k])=>k===id))
        .map(r=>({id:r.id,title:r.title,slot:r.slot,amount:r.items.find(([k])=>k===id)[1]}))
        .sort((a,b)=>a.title.localeCompare(b.title))

      return {
        result:{
          ...summarizeProduct(state,p),
          barcode:p.barcode||null,
          usdaMatch:microMatch?.match||null,
          per100:formatNutrition(per100,{includeMicros}),
          variants,
          usedInRecipeCount:usedInRecipes.length,
          usedInRecipes:usedInRecipes.slice(0,30),
        },
      }
    },
  },
  {
    name:'compare_products',
    description:'Compare products side by side on unit cost and per-100 nutrients, find the cheapest mixed-pack combination for a required amount (via cheapest()), or find weekly pack savings across a planned week (via swapOffers() + cheapest()).',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        productIds:{type:'array',items:{type:'string'},minItems:1,maxItems:20,description:'Specific product IDs to compare.'},
        generic:{type:'string',description:'Compare all pack variants sharing this generic food ID (e.g. chicken, rice, broccoli, yogurt).'},
        requiredAmount:{type:'number',exclusiveMinimum:0,maximum:50000,description:'Optional needed quantity (g/ml) to compute single-pack and optimal mixed-pack checkout costs.'},
        week:{type:'string',description:'Optional YYYY-MM-DD week. When productIds and generic are omitted, compares pack swap and mixed-pack options for that week.'},
        nutrients:{type:'array',items:{type:'string'},description:'Nutrient keys to compare per 100 g/ml (defaults to macros).'},
      },
    },
    run(args,state){
      const nutrientKeys=args.nutrients?.length?args.nutrients:MACRO_KEYS
      for(const k of nutrientKeys)assert(Object.hasOwn(ALL_NUTRIENT_META,k),`Unknown nutrient key: ${k}`)

      if(!args.productIds&&!args.generic){
        const weekStart=resolveWeek(args.week)
        const dates=week(weekStart)
        const stock=state.getStock(weekStart)
        const allMeals=dates.flatMap(d=>state.getPlan(d))
        const weekly=state.info(combine(allMeals,state.recipes),stock)
        const swaps=swapOffers(weekly.lines,state.products).map(s=>({
          ...s,
          fromName:state.products[s.from]?.name||s.from,
          toName:state.products[s.to]?.name||s.to,
        }))
        const mixedOffers=[]
        for(const l of weekly.lines){
          if(!l.packs)continue
          const g=l.p.generic||l.p.id
          const available=Object.values(state.products).filter(p=>
            !wholeThighs(p)&&(p.generic||p.id)===g&&p.unit===l.p.unit&&p.price>0&&
            (!weekly.lines.some(z=>z.p.id===p.id)||p.id===l.p.id)
          )
          if(available.length<2)continue
          const opt=cheapest(available,l.q-l.have)
          const currentCost=money(l.packs*l.p.price)
          if(opt&&opt.cost<currentCost-0.005){
            mixedOffers.push({
              productId:l.p.id,
              name:l.p.name,
              neededAfterStock:round(Math.max(0,l.q-l.have),2),
              unit:l.p.unit,
              currentPacks:l.packs,
              currentCost,
              optimalCost:money(opt.cost),
              saving:money(currentCost-opt.cost),
              picks:opt.picks.map(([p,count])=>({
                productId:p.id,name:p.name,packs:count,size:p.size,unit:p.unit,price:money(p.price),subtotal:money(count*p.price),
              })),
            })
          }
        }
        return {result:{mode:'weekly_packs',weekStart,swaps,mixedPackOffers:mixedOffers}}
      }

      let list=[]
      if(args.productIds){
        assert(Array.isArray(args.productIds)&&args.productIds.length>=1&&args.productIds.length<=20,'productIds must have 1 to 20 entries')
        const seen=new Set()
        for(const id of args.productIds){
          assert(typeof id==='string'&&Object.hasOwn(state.products,id),`Product not found: ${id}`)
          if(!seen.has(id)){seen.add(id);list.push(state.products[id])}
        }
      }else{
        const g=args.generic.trim().toLowerCase()
        list=Object.values(state.products).filter(p=>(p.generic||p.id).toLowerCase()===g)
        assert(list.length>0,`No products found for generic group: ${args.generic}`)
      }

      const requiredAmount=args.requiredAmount??null
      if(requiredAmount!=null)assertPositiveNumber(requiredAmount,'requiredAmount',50000)

      const compared=list.map(p=>{
        const per100=state.info([[p.id,100]])
        const values={}
        for(const k of nutrientKeys)values[k]=per100.n[k]==null?null:round(per100.n[k],2)
        const entry={
          id:p.id,
          name:p.name,
          generic:p.generic||null,
          unit:p.unit,
          size:p.size,
          price:money(p.price),
          pricePer100:p.size>0?money(p.price*100/p.size):null,
          nutrientsPer100:values,
        }
        if(requiredAmount!=null){
          const packs=Math.ceil(requiredAmount/p.size-1e-10)||0
          entry.packsForRequired=packs
          entry.costForRequired=money(packs*p.price)
          entry.leftoverForRequired=round(packs*p.size-requiredAmount,2)
        }
        return entry
      }).sort((a,b)=>(a.costForRequired??a.pricePer100??Infinity)-(b.costForRequired??b.pricePer100??Infinity))

      const out={mode:'products',nutrientKeys,products:compared}
      if(requiredAmount!=null){
        out.requiredAmount=requiredAmount
        const units=new Set(list.map(p=>p.unit))
        if(units.size===1){
          const opt=cheapest(list.filter(p=>p.price>0),requiredAmount)
          if(opt){
            out.cheapestCombination={
              cost:money(opt.cost),
              picks:opt.picks.map(([p,count])=>({
                productId:p.id,name:p.name,packs:count,size:p.size,unit:p.unit,price:money(p.price),subtotal:money(count*p.price),
              })),
            }
          }
        }
      }
      return {result:out}
    },
  },
  {
    name:'get_week_plan',
    description:'View a 7-day meal plan (Mon–Sun) with daily meals, daily nutrition/cost, batched prep counts, weekly ingredient cost, pantry-adjusted checkout cost, and daily averages.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        week:{type:'string',description:'YYYY-MM-DD date within the desired week (normalized to Monday; defaults to today).'},
        includeNutrition:{type:'boolean',description:'Include full weekly & daily-average nutrition breakdown (default true).'},
        includeMicros:{type:'boolean',description:'Include micronutrient totals, coverage, and missing foods (default false).'},
      },
    },
    run(args,state){
      const weekStart=resolveWeek(args.week)
      return {
        result:buildWeekSummary(state,weekStart,{
          includeNutrition:args.includeNutrition??true,
          includeMicros:args.includeMicros??false,
        }),
      }
    },
  },
  {
    name:'generate_week',
    description:'Generate an optimized 7-day meal plan proposal (2 lunches + 2 dinners with chicken, mince, pork or pollock in 4/3-day batches, plus breakfast & snack) using pantry stock, ratings, favorites, budget, time, and calorie/protein targets. Pure read-only proposal; apply with set_week_plan.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        week:{type:'string',description:'YYYY-MM-DD date within the target week (used for pantry stock and output dates).'},
        budget:{type:'number',exclusiveMinimum:0,maximum:10000,description:'Weekly pack checkout budget in EUR (defaults to saved generator preference or 100).'},
        maxMinutes:{type:'number',exclusiveMinimum:0,maximum:1440,description:'Max recipe prep minutes (defaults to saved preference or 60).'},
        kcal:{type:'number',minimum:0,maximum:20000,description:'Daily calorie target (defaults to saved preference or 3000).'},
        protein:{type:'number',minimum:0,maximum:1000,description:'Daily minimum protein in g (defaults to saved preference or 150).'},
        minRating:{type:'integer',minimum:0,maximum:5,description:'Minimum star rating filter (defaults to saved preference or 0).'},
        preferred:{type:'array',items:{type:'string'},description:'Preferred food/ingredient IDs (defaults to saved preference).'},
        excluded:{type:'array',items:{type:'string'},description:'Excluded food/ingredient IDs (defaults to saved preference).'},
        batchChicken:{type:'boolean',description:'One shared chicken prep for all mains with low-attention sides.'},
        useValue:{type:'boolean',description:'Include budget recipes in week planning (default true).'},
        usePacks:{type:'boolean',description:'Prefer fewer leftovers, especially fresh foods (default true).'},
        locks:{type:'array',items:{type:'string'},description:'Recipe IDs to lock into the proposal.'},
        lockedPortions:{type:'object',additionalProperties:{type:'number',exclusiveMinimum:0,maximum:100},description:'Portions per day by locked recipe ID.'},
        previous:{type:'array',items:{type:'string'},description:'Recipe IDs from a previous proposal to avoid repeating on reroll.'},
        seed:{type:'integer',description:'Random seed for deterministic variety/rerolling (default 1).'},
        includeMicros:{type:'boolean',description:'Include weekly micronutrient coverage in proposal (default false).'},
      },
    },
    run(args,state){
      const weekStart=resolveWeek(args.week)
      const dates=week(weekStart)
      const stock=state.getStock(weekStart)
      const prefs=state.getGeneratorPrefs()

      const batchChicken=args.batchChicken??prefs.batchChicken??false
      assert(typeof batchChicken==='boolean','Invalid batchChicken')
      const useValue=args.useValue??prefs.useValue??true
      assert(typeof useValue==='boolean','Invalid useValue')
      const usePacks=args.usePacks??prefs.usePacks??true
      assert(typeof usePacks==='boolean','Invalid usePacks')
      const budgetVal=args.budget??prefs.budget??100
      const maxMinutes=args.maxMinutes??prefs.maxMinutes??60
      const kcal=args.kcal??prefs.kcal??3000
      const protein=args.protein??prefs.protein??150
      const minRating=args.minRating??prefs.minRating??0
      const preferred=args.preferred??prefs.preferred??[]
      const excluded=args.excluded??prefs.excluded??[]
      const locks=args.locks??[]
      const lockedPortions=args.lockedPortions??{}
      assert(isPlainObject(lockedPortions),'lockedPortions must be a map')
      const previous=args.previous??[]
      const seed=args.seed??1

      assertPositiveNumber(budgetVal,'budget',10000)
      assertPositiveNumber(maxMinutes,'maxMinutes',1440)
      assertNonNegativeNumber(kcal,'kcal',20000)
      assertNonNegativeNumber(protein,'protein',1000)
      assert(Number.isInteger(minRating)&&minRating>=0&&minRating<=5,'minRating must be an integer 0..5')
      assert(Array.isArray(preferred)&&Array.isArray(excluded),'preferred and excluded must be arrays')
      assert(!preferred.some(x=>excluded.includes(x)),'A food cannot be in both preferred and excluded')
      assert(Array.isArray(locks)&&Array.isArray(previous),'locks and previous must be arrays')
      for(const [id,q] of Object.entries(lockedPortions)){
        assert(locks.includes(id),'Portion overrides must be for locked recipes')
        assertPositiveNumber(q,'Locked portions',100)
      }
      for(const id of locks)assert(Object.hasOwn(state.recipes,id),`Locked recipe not found: ${id}`)
      assert(Number.isInteger(seed),'seed must be an integer')

      const favorites=Object.entries(state.hearts).filter(([,v])=>v).map(([id])=>id)
      const proposal=generate({
        recipes:batchChicken?batchBook(state.recipes,state.products):state.recipes,
        products:state.products,
        stock,
        budget:budgetVal,useValue,usePacks,
        preferred,
        excluded,
        favorites,
        ratings:state.ratings,
        kcal,
        protein,
        minRating,
        seed,
        maxMinutes,
        locks,lockedPortions,
        previous,
      })

      if(!proposal){
        return {
          result:{
            found:false,
            weekStart,
            reason:'No matching weekly plan found. Try increasing maxMinutes, adjusting locks, or reducing exclusions.',
          },
        }
      }

      const meals=proposal.days.flat()
      const t=state.info(combine(meals,state.recipes),stock)
      const batches=sumItems(meals.map(x=>[x.id,x.qty])).map(([id,qty])=>({
        id,
        title:state.recipes[id].title,
        slot:state.recipes[id].slot,
        totalPortions:round(qty,2),
      }))
      const out={
        found:true,
        weekStart,
        weekEnd:dates[6],
        seed,
        budget:money(budgetVal),
        checkout:money(t.checkout),
        overBudget:money(Math.max(0,t.checkout-budgetVal)),
        chicken:prepSummary(state.recipes,state.products,meals),
        unused:unusedPacks(t.lines),
        cost:money(t.cost),
        dailyAverage:{
          cost:money(t.cost/7),
          kcal:t.n.kcal==null?null:round(t.n.kcal/7,1),
          protein:t.n.protein==null?null:round(t.n.protein/7,1),
          carbs:t.n.carbs==null?null:round(t.n.carbs/7,1),
          fat:t.n.fat==null?null:round(t.n.fat/7,1),
          fiber:t.n.fiber==null?null:round(t.n.fiber/7,1),
        },
        batches,
        days:proposal.days.map((dayMeals,i)=>({
          date:dates[i],
          weekday:WEEKDAYS[i],
          meals:dayMeals.map(({id,qty})=>({id,title:state.recipes[id].title,slot:state.recipes[id].slot,qty})),
        })),
      }
      if(args.includeMicros){
        out.nutrition={
          weekly:formatNutrition(t,{includeMicros:true}),
          dailyAverage:formatNutrition(t,{includeMicros:true,divisor:7}),
        }
      }
      return {result:out}
    },
  },
  {
    name:'get_shopping_list',
    description:'Compute a week’s shopping list and basket plan with pantry stock deductions, pack rounding, bought checkmarks, always-on-hand staples, desired pack overrides (cart:YYYY-MM-DD), synced AH cart snapshot comparison, and pack swap suggestions. Read-only; never transfers to AH.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        week:{type:'string',description:'YYYY-MM-DD date within the week (normalized to Monday; defaults to today).'},
        onlyToBuy:{type:'boolean',description:'Only return lines that need packs or have a non-zero target/override (default false).'},
        includeSwaps:{type:'boolean',description:'Include cheaper single-pack swap offers (default true).'},
      },
    },
    run(args,state){
      const weekStart=resolveWeek(args.week)
      const dates=week(weekStart)
      const stock=state.getStock(weekStart)
      const allMeals=dates.flatMap(d=>state.getPlan(d))
      const weekly=state.info(combine(allMeals,state.recipes),stock)
      const overrides=state.getCartOverrides(weekStart)
      const always=state.getStaples()
      const cartMatchesWeek=Boolean(state.feed?.cartDate&&dates.includes(state.feed.cartWeek||state.feed.cartDate))
      const activeCart=cartMatchesWeek&&Array.isArray(state.feed.cart)?state.feed.cart:[]

      const isChecked=({p,packs})=>packs>0&&state.getBought(weekStart,p.id)>=packs
      const bLines=basketLines({
        lines:weekly.lines,
        products:state.products,
        cart:activeCart,
        overrides,
        always,
        bought:id=>state.getBought(weekStart,id),
      })
      const lineById=new Map(weekly.lines.map(l=>[l.p.id,l]))
      const enriched=bLines.map(b=>{
        const w=lineById.get(b.id)
        const bought=isChecked({p:{id:b.id},packs:b.packs})
        return {
          productId:b.id,
          name:b.name,
          foodName:foodName(state.products[b.id]),
          sku:b.sku||null,
          url:b.url||'',
          unit:b.unit,
          packSize:b.size,
          packPrice:money(b.price),
          needed:round(b.needed,2),
          have:round(w?.have??stock[b.id]??0,2),
          left:round(w?.left??0,2),
          packsNeeded:b.packs,
          bought,
          isStaple:Boolean(always[b.id]),
          hasOverride:Object.hasOwn(overrides,b.id),
          targetPacks:b.target,
          inAhCart:b.current,
          deltaPacks:b.delta,
          usedCost:money(w?.used??0),
          packCost:money(b.packs*b.price),
          targetCost:money(b.target*b.price),
          deltaCost:money(b.extra),
        }
      }).sort((a,b)=>Number(!a.targetPacks&&!a.packsNeeded)-Number(!b.targetPacks&&!b.packsNeeded)||b.targetCost-a.targetCost||a.name.localeCompare(b.name))

      const filtered=args.onlyToBuy?enriched.filter(x=>x.packsNeeded>0||x.targetPacks>0||x.hasOverride):enriched
      const draft=cartDraft(bLines)
      const swaps=args.includeSwaps!==false?swapOffers(weekly.lines,state.products).map(s=>({
        ...s,
        fromName:state.products[s.from]?.name||s.from,
        toName:state.products[s.to]?.name||s.to,
      })):[]

      return {
        result:{
          weekStart,
          weekEnd:dates[6],
          feedCartDate:state.feed?.cartDate||null,
          cartMatchesWeek,
          summary:{
            lineCount:enriched.length,
            totalPacksNeeded:enriched.reduce((s,x)=>s+x.packsNeeded,0),
            totalTargetPacks:enriched.reduce((s,x)=>s+x.targetPacks,0),
            totalDeltaPacks:enriched.reduce((s,x)=>s+x.deltaPacks,0),
            usedCost:money(weekly.cost),
            buyCost:money(weekly.checkout),
            targetCost:money(enriched.reduce((s,x)=>s+x.targetCost,0)),
            remainingDeltaCost:money(enriched.reduce((s,x)=>s+x.deltaCost,0)),
            draftLineCount:draft.length,
          },
          lines:filtered,
          swaps,
          staples:Object.keys(always).sort(),
          overrides,
        },
      }
    },
  },
  {
    name:'get_diary',
    description:'View logged food diary entries and nutrition summary (macros + micronutrients with coverage and missing counts) for a day or a 7-day week, compared against planned meals.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        date:{type:'string',description:'YYYY-MM-DD target date (defaults to today).'},
        range:{type:'string',enum:['day','week'],description:'Return a single day or a 7-day Mon–Sun week summary (default day).'},
        includeMicros:{type:'boolean',description:'Include micronutrients with coverage and missing counts (default true for day, false for week).'},
      },
    },
    run(args,state){
      const d=resolveDate(args.date)
      const range=args.range??'day'
      assert(range==='day'||range==='week',`Invalid range: ${range}`)
      const includeMicros=args.includeMicros??(range==='day')

      if(range==='day'){
        const list=state.getLog(d)
        const agg=intake(list)
        const plannedMeals=state.getPlan(d)
        const planned=state.info(combine(plannedMeals,state.recipes))
        const loggedNutr=formatIntakeNutrition(agg,{includeMicros})
        const plannedNutr=formatNutrition(planned,{includeMicros})
        return {
          result:{
            date:d,
            entries:list.map((x,index)=>({
              index,
              title:x.title,
              qty:x.qty,
              unit:x.unit,
              cost:money((x.cost||0)*x.qty),
              kcal:x.n?.kcal==null?null:round(x.n.kcal*x.qty,1),
              protein:x.n?.protein==null?null:round(x.n.protein*x.qty,1),
              carbs:x.n?.carbs==null?null:round(x.n.carbs*x.qty,1),
              fat:x.n?.fat==null?null:round(x.n.fat*x.qty,1),
            })),
            logged:{cost:money(agg.cost),nutrition:loggedNutr},
            planned:{
              meals:plannedMeals.map(m=>({id:m.id,title:state.recipes[m.id].title,qty:m.qty})),
              cost:money(planned.cost),
              nutrition:plannedNutr,
            },
            delta:{
              kcal:loggedNutr.macros.kcal!=null&&plannedNutr.macros.kcal!=null?round(loggedNutr.macros.kcal-plannedNutr.macros.kcal,1):null,
              protein:loggedNutr.macros.protein!=null&&plannedNutr.macros.protein!=null?round(loggedNutr.macros.protein-plannedNutr.macros.protein,1):null,
              carbs:loggedNutr.macros.carbs!=null&&plannedNutr.macros.carbs!=null?round(loggedNutr.macros.carbs-plannedNutr.macros.carbs,1):null,
              fat:loggedNutr.macros.fat!=null&&plannedNutr.macros.fat!=null?round(loggedNutr.macros.fat-plannedNutr.macros.fat,1):null,
            },
          },
        }
      }

      const dates=week(d)
      const days=dates.map((dayStr,i)=>{
        const list=state.getLog(dayStr)
        const agg=intake(list)
        const planned=state.info(combine(state.getPlan(dayStr),state.recipes))
        return {
          date:dayStr,
          weekday:WEEKDAYS[i],
          entryCount:list.length,
          loggedCost:money(agg.cost),
          loggedKcal:agg.n.kcal==null?null:round(agg.n.kcal,1),
          loggedProtein:agg.n.protein==null?null:round(agg.n.protein,1),
          plannedKcal:planned.n.kcal==null?null:round(planned.n.kcal,1),
          plannedProtein:planned.n.protein==null?null:round(planned.n.protein,1),
        }
      })
      const allEntries=dates.flatMap(dayStr=>state.getLog(dayStr))
      const weekAgg=intake(allEntries)
      const loggedDays=days.filter(x=>x.entryCount>0).length
      const weekPlanned=state.info(combine(dates.flatMap(dayStr=>state.getPlan(dayStr)),state.recipes))
      return {
        result:{
          weekStart:dates[0],
          weekEnd:dates[6],
          loggedDays,
          days,
          weeklyLogged:{cost:money(weekAgg.cost),nutrition:formatIntakeNutrition(weekAgg,{includeMicros})},
          dailyAverageLogged:loggedDays>0?{
            overLoggedDays:loggedDays,
            cost:money(weekAgg.cost/loggedDays),
            nutrition:formatIntakeNutrition(weekAgg,{includeMicros,divisor:loggedDays}),
          }:null,
          weeklyPlanned:{cost:money(weekPlanned.cost),nutrition:formatNutrition(weekPlanned,{includeMicros})},
        },
      }
    },
  },
  {
    name:'get_cook_session',
    description:'Inspect the active cooking session for a week (equipment stations, active timers, busy conflicts, shared rice/pasta bases, scaled batch ingredients) or preview planned batches when idle.',
    annotations:{readOnlyHint:true},
    inputSchema:{
      type:'object',
      properties:{
        week:{type:'string',description:'YYYY-MM-DD date within the week (normalized to Monday; defaults to today).'},
        now:{type:'number',description:'Optional epoch timestamp in ms for timer countdown calculations.'},
      },
    },
    run(args,state){
      const weekStart=resolveWeek(args.week)
      const now=args.now??Date.now()
      assert(Number.isFinite(now),'now must be a finite timestamp')
      const session=state.getCook(weekStart)
      const dates=week(weekStart)
      const plannedBatches=sumItems(dates.flatMap(d=>state.getPlan(d)).map(x=>[x.id,x.qty])).map(([id,portions])=>({
        id,
        title:state.recipes[id].title,
        slot:state.recipes[id].slot,
        portions:round(portions,2),
      }))

      if(!session){
        return {result:{weekStart,active:false,readyToPack:false,sharedBases:[],board:[],plannedBatches}}
      }
      return {result:{...buildCookBoardView(state,weekStart,session,now),plannedBatches}}
    },
  },
  {
    name:'get_preferences',
    description:'Read display preferences, weekly planner defaults, start week, always-on-hand staples, and a compact kitchen overview (counts, available sort orders, slots, appliances, and nutrient keys).',
    annotations:{readOnlyHint:true},
    inputSchema:{type:'object',properties:{}},
    run(_args,state){
      return {
        result:{
          display:state.getDisplayPrefs(),
          generator:state.getGeneratorPrefs(),
          startWeek:state.startWeek,
          staplesAlways:Object.keys(state.getStaples()).sort(),
          overview:{
            recipeCount:Object.keys(state.recipes).length,
            customRecipeCount:state.customRecipes.size,
            productCount:Object.keys(state.products).length,
            customProductCount:state.customProducts.size,
            savedRecipeCount:Object.values(state.hearts).filter(Boolean).length,
            ratedRecipeCount:Object.values(state.ratings).filter(v=>v>0).length,
            hasAhFeed:Boolean(state.feed),
            ahCartDate:state.feed?.cartDate||null,
            slots:[...slots],
            sorts:[...sorts],
            appliances:Object.keys(appliances),
            macroKeys:MACRO_KEYS,
            microKeys:MICRO_KEYS,
          },
        },
      }
    },
  },

  // === WRITE TOOLS ===

  {
    name:'save_recipe',
    description:'Create a new recipe or update an existing recipe (title, slot, minutes, ingredients, method steps, storage note). Preserves existing images without echoing base64 data.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      properties:{
        id:{type:'string',description:'Recipe slug ID. Omit when creating to auto-generate from title.'},
        title:{type:'string',maxLength:95,description:'Recipe title (required when creating).'},
        slot:{type:'string',enum:slots,description:'Meal slot (required when creating).'},
        minutes:{type:'number',exclusiveMinimum:0,maximum:1440,description:'Prep/cook time in minutes (required when creating).'},
        items:{
          type:'array',
          minItems:1,
          maxItems:999,
          description:'Ingredients per 1 portion (required when creating).',
          items:{
            type:'object',
            required:['productId','amount'],
            properties:{
              productId:{type:'string'},
              amount:{type:'number',exclusiveMinimum:0,maximum:1e7},
            },
          },
        },
        steps:{type:'array',minItems:1,items:{type:'string',maxLength:16000},description:'Ordered method steps (required when creating).'},
        keep:{type:'string',maxLength:1000,description:'Storage & reheating notes.'},
        resetSteps:{type:'boolean',description:'Reset step completion checkmarks (defaults to true when steps are created/updated).'},
      },
    },
    run(args,state){
      const existing=args.id&&Object.hasOwn(state.recipes,args.id)?state.recipes[args.id]:null
      const created=!existing
      const id=existing?existing.id:(args.id?args.id:slugify(args.title,state.recipes))
      assert(isId(id),`Invalid recipe id: ${id}`)

      const title=(args.title!==undefined?args.title:existing?.title)?.trim()
      assert(typeof title==='string'&&title.length>0&&title.length<=512,'title is required')
      const slot=args.slot!==undefined?args.slot:existing?.slot
      assert(slots.includes(slot),`Invalid slot: ${slot}`)
      const minutes=args.minutes!==undefined?args.minutes:existing?.minutes
      assertPositiveNumber(minutes,'minutes',1440)

      let items
      if(args.items!==undefined){
        assert(Array.isArray(args.items)&&args.items.length>0&&args.items.length<1000,'items must be a non-empty array')
        const raw=args.items.map((x,i)=>{
          assert(isPlainObject(x),`items[${i}] must be an object`)
          assert(typeof x.productId==='string'&&Object.hasOwn(state.products,x.productId),`Product not found: ${x.productId}`)
          assertPositiveNumber(x.amount,`items[${i}].amount`)
          return [x.productId,x.amount]
        })
        items=sumItems(raw)
      }else{
        assert(existing,'items is required when creating a recipe')
        items=existing.items.map(([k,v])=>[k,v])
      }

      let steps
      if(args.steps!==undefined){
        assert(Array.isArray(args.steps)&&args.steps.length>0,'steps must be a non-empty array')
        steps=args.steps.map(s=>String(s).trim()).filter(Boolean)
        assert(steps.length>0,'steps must contain at least one non-empty step')
      }else{
        assert(existing,'steps is required when creating a recipe')
        steps=[...existing.steps]
      }

      const keep=args.keep!==undefined?String(args.keep):(existing?.keep||'')
      const recipe={id,title,slot,minutes,items,steps,keep}
      if(existing?.image)recipe.image=existing.image
      if(existing?.original)recipe.original=existing.original

      const changes={['recipe:'+id]:recipe}
      const shouldReset=args.resetSteps!==undefined?Boolean(args.resetSteps):(args.steps!==undefined||created)
      if(shouldReset){
        for(let i=0;i<steps.length;i++)changes[`step:${id}.${i}`]=false
      }
      validateChanges(changes)

      const t=state.info(items)
      return {
        result:{
          id,
          created,
          title:recipe.title,
          slot:recipe.slot,
          minutes:recipe.minutes,
          ingredientCount:recipe.items.length,
          stepCount:recipe.steps.length,
          ...safeImage(recipe.image),
          costPerPortion:money(t.cost),
          nutrition:formatNutrition(t,{includeMicros:false}),
        },
        changes,
      }
    },
  },
  {
    name:'duplicate_recipe',
    description:'Duplicate an existing recipe under a new ID and title, copying ingredients, steps, storage note, and image reference.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      required:['sourceId'],
      properties:{
        sourceId:{type:'string',description:'Existing recipe ID to duplicate.'},
        id:{type:'string',description:'Optional new slug ID (auto-generated from title if omitted).'},
        title:{type:'string',maxLength:95,description:'Optional new title (defaults to "<source title> copy").'},
      },
    },
    run(args,state){
      const src=state.recipes[args.sourceId]
      assert(src,`Recipe not found: ${args.sourceId}`)
      const title=(args.title??`${src.title} copy`).trim()
      assert(title.length>0&&title.length<=512,'title must be non-empty')
      const id=args.id??slugify(title,state.recipes)
      assert(isId(id),`Invalid recipe id: ${id}`)
      assert(!Object.hasOwn(state.recipes,id),`Recipe already exists: ${id}`)

      const copy={
        id,
        title,
        slot:src.slot,
        minutes:src.minutes,
        items:src.items.map(([k,v])=>[k,v]),
        steps:[...src.steps],
        keep:src.keep||'',
      }
      if(src.image)copy.image=src.image
      const changes={['recipe:'+id]:copy}
      validateChanges(changes)

      return {
        result:{
          id,
          sourceId:src.id,
          title:copy.title,
          slot:copy.slot,
          minutes:copy.minutes,
          ingredientCount:copy.items.length,
          ...safeImage(copy.image),
        },
        changes,
      }
    },
  },
  {
    name:'rate_recipe',
    description:'Set a recipe’s 1–5 star rating or clear it with 0.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      required:['id','rating'],
      properties:{
        id:{type:'string',description:'Recipe ID.'},
        rating:{type:'integer',minimum:0,maximum:5,description:'Star rating (1–5) or 0 to clear.'},
      },
    },
    run(args,state){
      assert(typeof args.id==='string'&&Object.hasOwn(state.recipes,args.id),`Recipe not found: ${args.id}`)
      assert(Number.isInteger(args.rating)&&args.rating>=0&&args.rating<=5,'rating must be an integer from 0 to 5')
      const changes={['rating:'+args.id]:args.rating}
      validateChanges(changes)
      return {result:{id:args.id,title:state.recipes[args.id].title,rating:args.rating},changes}
    },
  },
  {
    name:'set_favorite',
    description:'Save or unsave a recipe as a favorite (heart).',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      required:['id','saved'],
      properties:{
        id:{type:'string',description:'Recipe ID.'},
        saved:{type:'boolean',description:'True to save as favorite, false to unsave.'},
      },
    },
    run(args,state){
      assert(typeof args.id==='string'&&Object.hasOwn(state.recipes,args.id),`Recipe not found: ${args.id}`)
      assert(typeof args.saved==='boolean','saved must be a boolean')
      const changes={['heart:'+args.id]:args.saved}
      validateChanges(changes)
      return {result:{id:args.id,title:state.recipes[args.id].title,saved:args.saved},changes}
    },
  },
  {
    name:'set_recipe_steps',
    description:'Mark a single recipe method step done/undone or reset all step checkmarks for a recipe.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      required:['id'],
      properties:{
        id:{type:'string',description:'Recipe ID.'},
        step:{type:'integer',minimum:0,description:'0-based step index to mark.'},
        done:{type:'boolean',description:'Done state for the specified step.'},
        reset:{type:'boolean',description:'When true, reset all steps for this recipe to false.'},
      },
    },
    run(args,state){
      const r=state.recipes[args.id]
      assert(r,`Recipe not found: ${args.id}`)
      const changes={}
      if(args.reset){
        for(let i=0;i<r.steps.length;i++)changes[`step:${r.id}.${i}`]=false
      }else{
        assert(Number.isInteger(args.step)&&args.step>=0&&args.step<r.steps.length,`step must be 0..${r.steps.length-1}`)
        assert(typeof args.done==='boolean','done must be a boolean')
        changes[`step:${r.id}.${args.step}`]=args.done
      }
      validateChanges(changes)
      return {
        result:{
          id:r.id,
          title:r.title,
          steps:r.steps.map((text,index)=>({
            index,
            text,
            done:Object.hasOwn(changes,`step:${r.id}.${index}`)?changes[`step:${r.id}.${index}`]:Boolean(state.records[`step:${r.id}.${index}`]),
          })),
        },
        changes,
      }
    },
  },
  {
    name:'save_product',
    description:'Create a new product, create a new pack variant (via variantOf), or edit an existing product’s name, pack size, price, AH URL, generic nutrient match, and per-100 nutrients.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      properties:{
        id:{type:'string',description:'Product slug ID. Omit when creating to auto-generate from name.'},
        variantOf:{type:'string',description:'Optional existing product ID to clone as a new pack variant (inherits unit, generic match, and per-100 nutrients).'},
        name:{type:'string',maxLength:150,description:'Product display name (required when creating without variantOf).'},
        size:{type:'number',exclusiveMinimum:0,maximum:1e7,description:'Usable pack size in unit (required when creating).'},
        unit:{type:'string',enum:['g','ml'],description:'Unit (required when creating; preserved on existing products).'},
        price:{type:'number',minimum:0,maximum:1e7,description:'Price per pack in EUR (required when creating).'},
        url:{type:'string',maxLength:2000,description:'Optional www.ah.nl product URL.'},
        retailer:{type:'string',enum:Object.keys(stores)},
        listing:{type:'string',maxLength:256},
        barcode:{type:'string'},
        observed:{type:'string',description:'Original observation date. Clear for a manual price.'},
        discount:{type:'boolean'},
        generic:{type:'string',description:'Optional generic food ID for USDA micronutrient matching and pack grouping. Pass empty string to clear.'},
        n:{
          type:'object',
          description:'Per-100 g/ml nutrition values (requires kcal, protein, carbs, fat on create; partial patches merge on update).',
          additionalProperties:{type:'number',minimum:0,maximum:1e7},
        },
      },
    },
    run(args,state){
      const existing=args.id&&Object.hasOwn(state.products,args.id)?state.products[args.id]:null
      const baseVariant=args.variantOf?state.products[args.variantOf]:null
      if(args.variantOf)assert(baseVariant,`Base product not found for variantOf: ${args.variantOf}`)
      assert(!(existing&&baseVariant),'Cannot pass both an existing id and variantOf')

      const seed=existing||baseVariant
      const created=!existing
      const name=(args.name!==undefined?args.name:seed?.name)?.trim()
      assert(typeof name==='string'&&name.length>0&&name.length<=512,'name is required')
      const id=existing?existing.id:(args.id?args.id:slugify(name,state.products))
      assert(isId(id),`Invalid product id: ${id}`)

      const unit=existing?existing.unit:(args.unit??baseVariant?.unit)
      assert(unit==='g'||unit==='ml','unit must be "g" or "ml"')
      if(existing&&args.unit!==undefined)assert(args.unit===existing.unit,'Cannot change unit of an existing product')

      const size=args.size!==undefined?args.size:seed?.size
      assertPositiveNumber(size,'size')
      const price=args.price!==undefined?args.price:seed?.price
      assertNonNegativeNumber(price,'price')

      const rawUrl=args.url!==undefined?String(args.url).trim():(existing?.url||'')
      let url=''
      if(rawUrl){
        const path=itemPath(rawUrl)
        assert(path,'url must be a valid www.ah.nl product link')
        url='https://www.ah.nl'+path
        const code=path.split('/')[3]
        const dup=Object.values(state.products).find(x=>x.id!==id&&sku(x)===code)
        assert(!dup,`That AH pack (${code}) already exists as product "${dup.id}"`)
      }

      let generic
      if(args.generic!==undefined){
        generic=args.generic?String(args.generic).trim():''
        if(generic)assert(isId(generic),`Invalid generic id: ${generic}`)
      }else if(baseVariant){
        generic=baseVariant.generic??baseVariant.id
      }else{
        generic=existing?.generic||''
      }

      const mergedN={...(seed?.n||{})}
      if(args.n!==undefined){
        assert(isPlainObject(args.n),'n must be an object of nutrient values per 100')
        for(const [k,v] of Object.entries(args.n)){
          assert(Object.hasOwn(ALL_NUTRIENT_META,k),`Unknown nutrient key: ${k}`)
          assertNonNegativeNumber(v,`n.${k}`)
          mergedN[k]=v
        }
      }
      for(const reqKey of ['kcal','protein','fat','carbs']){
        assert(Number.isFinite(mergedN[reqKey]),`n.${reqKey} is required`)
      }

      const product={
        id,
        name,
        unit,
        size,
        price,
        url,
        n:mergedN,
        source:'Custom',
        date:localToday(),
      }
      if(generic)product.generic=generic
      if(existing?.image&&existing.url===url)product.image=existing.image
      if(existing?.barcode)product.barcode=existing.barcode
      if(existing?.english&&name===existing.name)product.english=existing.english
      if(existing?.retailer||args.retailer){
        const ref=existing?.retailer?existing:args
        assert(Object.hasOwn(stores,ref.retailer),'Unknown retailer')
        const observed=existing&&(existing.price!==price||existing.size!==size)?'':ref.observed||''
        Object.assign(product,{retailer:ref.retailer,listing:ref.listing||'',barcode:ref.barcode||'',observed,discount:!!observed&&!!ref.discount})
        assert(productLink(product),'Invalid catalog reference')
        assert(!url||url===productLink(product),'Mismatched product URL')
        assert(!Object.values(state.products).some(p=>p.id!==id&&sameListing(product,p)),'Product already saved')
        if(observed)product.source=product.listing?'Checkjebon':'Open Prices'
        if(existing?.source==='Estimate')product.source='Estimate'
      }

      const changes={['product:'+id]:product}
      validateChanges(changes)
      return {
        result:{
          created,
          product:summarizeProduct({...state,customProducts:new Set([...state.customProducts,id])},product),
        },
        changes,
      }
    },
  },
  {
    name:'set_day_plan',
    description:'Set, add, swap, or remove planned meals for a single date (plan:YYYY-MM-DD).',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      required:['date'],
      properties:{
        date:{type:'string',description:'Target date YYYY-MM-DD.'},
        meals:{
          type:'array',
          description:'Full replacement list of meals for the day (empty array clears the day).',
          items:{
            type:'object',
            required:['id'],
            properties:{
              id:{type:'string',description:'Recipe ID.'},
              qty:{type:'number',exclusiveMinimum:0,maximum:1000,description:'Portions (default 1).'},
            },
          },
        },
        action:{type:'string',enum:['add','swap','remove'],description:'Incremental edit action when meals is not provided.'},
        recipeId:{type:'string',description:'Recipe ID for add or swap.'},
        qty:{type:'number',exclusiveMinimum:0,maximum:1000,description:'Portions for add or swap (default 1).'},
        index:{type:'integer',minimum:0,description:'0-based meal index for swap or remove.'},
      },
    },
    run(args,state){
      const d=assertDate(args.date)
      let next
      if(args.meals!==undefined){
        next=normalizeMealsInput(state,args.meals)
      }else{
        const cur=state.getPlan(d).map(x=>({id:x.id,qty:x.qty}))
        assert(['add','swap','remove'].includes(args.action),'Provide either meals or action (add, swap, remove)')
        if(args.action==='add'){
          assert(typeof args.recipeId==='string'&&Object.hasOwn(state.recipes,args.recipeId),`Recipe not found: ${args.recipeId}`)
          const qty=args.qty??1
          assertPositiveNumber(qty,'qty',1000)
          cur.push({id:args.recipeId,qty})
        }else if(args.action==='swap'){
          assert(Number.isInteger(args.index)&&args.index>=0&&args.index<cur.length,`index out of range (0..${cur.length-1})`)
          assert(typeof args.recipeId==='string'&&Object.hasOwn(state.recipes,args.recipeId),`Recipe not found: ${args.recipeId}`)
          const qty=args.qty??cur[args.index].qty
          assertPositiveNumber(qty,'qty',1000)
          cur[args.index]={id:args.recipeId,qty}
        }else{
          assert(Number.isInteger(args.index)&&args.index>=0&&args.index<cur.length,`index out of range (0..${cur.length-1})`)
          cur.splice(args.index,1)
        }
        next=cur
      }

      const changes={['plan:'+d]:next}
      validateChanges(changes)
      const t=state.info(combine(next,state.recipes))
      return {
        result:{
          date:d,
          meals:next.map((m,index)=>({index,id:m.id,title:state.recipes[m.id].title,slot:state.recipes[m.id].slot,qty:m.qty})),
          cost:money(t.cost),
          kcal:t.n.kcal==null?null:round(t.n.kcal,1),
          protein:t.n.protein==null?null:round(t.n.protein,1),
        },
        changes,
      }
    },
  },
  {
    name:'set_week_plan',
    description:'Replace an entire 7-day week plan (Mon–Sun) using a saved menuId, a preset (starter, budget, value, copy_previous, clear) or explicit 7-day meals (e.g. from generate_week).',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      properties:{
        week:{type:'string',description:'YYYY-MM-DD date within the target week (normalized to Monday; defaults to today).'},
        menuId:{type:'string',description:'Saved menu ID from list_menus.'},
        preset:{type:'string',enum:['starter','budget','value','copy_previous','clear'],description:'Preset for all 7 days. value is the lower-cost Budget week, budget is the older Classic week.'},
        days:{
          type:'array',
          minItems:7,
          maxItems:7,
          description:'Explicit 7-day plan (Mon–Sun), each entry either an array of {id,qty} or {meals:[{id,qty}]}.',
          items:{
            oneOf:[
              {type:'array',items:{type:'object',required:['id'],properties:{id:{type:'string'},qty:{type:'number'}}}},
              {type:'object',required:['meals'],properties:{date:{type:'string'},meals:{type:'array',items:{type:'object',required:['id'],properties:{id:{type:'string'},qty:{type:'number'}}}}}},
            ],
          },
        },
      },
    },
    run(args,state){
      const weekStart=resolveWeek(args.week)
      const dates=week(weekStart)
      assert([args.preset,args.days,args.menuId].filter(Boolean).length===1,'Provide exactly one of preset or days or menuId')

      let plannedDays
      if(args.menuId){
        const menu=state.records['menu:'+args.menuId]
        assert(isId(args.menuId)&&menu,'Menu missing')
        assert(menu.days.flat().every(x=>Object.hasOwn(state.recipes,x.id)),'Missing recipe')
        plannedDays=menuSnapshot(menu.name,menu.days).days
      }else if(args.preset){
        if(args.preset==='starter')plannedDays=dates.map((_,i)=>starter(i).filter(x=>Object.hasOwn(state.recipes,x.id)))
        else if(args.preset==='value')plannedDays=dates.map((_,i)=>valueWeek(i))
        else if(args.preset==='budget')plannedDays=dates.map((_,i)=>budget(i).filter(x=>Object.hasOwn(state.recipes,x.id)))
        else if(args.preset==='copy_previous')plannedDays=dates.map(d=>state.getPlan(dateAt(d,-7)).map(x=>({id:x.id,qty:x.qty})))
        else if(args.preset==='clear')plannedDays=dates.map(()=>[])
        else throw new Error(`Invalid preset: ${args.preset}`)
      }else{
        assert(Array.isArray(args.days)&&args.days.length===7,'days must have exactly 7 entries (Mon–Sun)')
        plannedDays=args.days.map(entry=>normalizeMealsInput(state,Array.isArray(entry)?entry:entry?.meals))
      }

      const changes={}
      for(let i=0;i<7;i++)changes['plan:'+dates[i]]=plannedDays[i]
      if(state.records['cart:'+weekStart]){
        const plannedItems=new Set(combine([...dates.flatMap(state.getPlan),...plannedDays.flat()],state.recipes).map(([id])=>id))
        changes['cart:'+weekStart]=args.menuId?Object.fromEntries(Object.entries(state.getCartOverrides(weekStart)).filter(([id])=>!plannedItems.has(id))):{}
      }
      validateChanges(changes)

      const nextState=buildState({...state.records,...changes})
      return {result:buildWeekSummary(nextState,weekStart,{includeNutrition:false}),changes}
    },
  },
  {
    name:'schedule_recipe',
    description:'Schedule or clear a recipe’s portions across a week: either auto-distribute totalPortions across the week (0 clears) or specify exact portionsByDate.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      required:['recipeId'],
      properties:{
        recipeId:{type:'string',description:'Recipe ID to schedule.'},
        week:{type:'string',description:'YYYY-MM-DD date within the target week (normalized to Monday; defaults to today).'},
        totalPortions:{type:'number',minimum:0,maximum:100,description:'Total portions to distribute across the week (0 removes recipe from the week).'},
        portionsByDate:{
          type:'object',
          description:'Explicit map of YYYY-MM-DD -> portions (0 removes from that day).',
          additionalProperties:{type:'number',minimum:0,maximum:100},
        },
      },
    },
    run(args,state){
      const id=args.recipeId
      assert(typeof id==='string'&&Object.hasOwn(state.recipes,id),`Recipe not found: ${id}`)
      const weekStart=resolveWeek(args.week)
      const dates=week(weekStart)
      assert((args.totalPortions!==undefined)!==(args.portionsByDate!==undefined),'Provide either totalPortions or portionsByDate')

      const targetByDate={}
      if(args.totalPortions!==undefined){
        const total=assertNonNegativeNumber(args.totalPortions,'totalPortions',100)
        const existing=dates.map(d=>state.getPlan(d).filter(x=>x.id===id).reduce((s,x)=>s+x.qty,0))
        let pending=total
        const order=dates.map((_,i)=>i).sort((a,b)=>Number(existing[b]>0)-Number(existing[a]>0))
        const vals=Array(7).fill(0)
        if(total>0){
          for(const i of order){
            vals[i]=Math.min(pending,existing[i]||1)
            pending-=vals[i]
          }
          vals[order[0]]=Math.round((vals[order[0]]+pending)*100)/100
        }
        dates.forEach((d,i)=>{targetByDate[d]=round(vals[i],2)})
      }else{
        assert(isPlainObject(args.portionsByDate),'portionsByDate must be an object')
        for(const [d,q] of Object.entries(args.portionsByDate)){
          assert(dates.includes(d),`Date ${d} is outside week starting ${weekStart}`)
          assertNonNegativeNumber(q,`portionsByDate[${d}]`,100)
          targetByDate[d]=round(q,2)
        }
      }

      const changes={}
      for(const d of dates){
        if(!Object.hasOwn(targetByDate,d))continue
        const old=state.getPlan(d).map(x=>({id:x.id,qty:x.qty}))
        const next=old.filter(x=>x.id!==id)
        const idx=old.findIndex(x=>x.id===id)
        if(targetByDate[d]>0)next.splice(idx===-1?next.length:idx,0,{id,qty:targetByDate[d]})
        if(JSON.stringify(old)!==JSON.stringify(next)){
          changes['plan:'+d]=next
        }
      }
      validateChanges(changes)
      const nextState=buildState({...state.records,...changes})
      const stock=nextState.getStock(weekStart)
      const meals=dates.flatMap(d=>nextState.getPlan(d))
      const weekly=nextState.info(combine(meals,nextState.recipes),stock)
      const bought=id=>nextState.getBought(weekStart,id)
      const cart=basketLines({
        lines:weekly.lines,products:nextState.products,overrides:nextState.getCartOverrides(weekStart),
        always:nextState.getStaples(),bought,
        cart:dates.includes(nextState.feed?.cartWeek||nextState.feed?.cartDate)?nextState.feed.cart:[],
      })
      const portions=meals.filter(x=>x.id===id).reduce((s,x)=>s+x.qty,0)
      return {
        result:{
          recipeId:id,
          title:state.recipes[id].title,
          weekStart,
          remainingBasketCost:basketEstimate(cart).total,
          portionsCoveredByPacks:batchCapacity(state.recipes[id].items,cart,stock,portions,bought),
          scheduledByDate:Object.fromEntries(dates.map(d=>[d,round(nextState.getPlan(d).filter(x=>x.id===id).reduce((s,x)=>s+x.qty,0),2)])),
          updatedDates:Object.keys(changes).map(k=>k.slice(5)),
        },
        changes,
      }
    },
  },
  {
    name:'update_pantry',
    description:'Update on-hand pantry quantities for a week (pantry:YYYY-MM-DD), or carry over estimated leftovers from a week into the following week.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      properties:{
        week:{type:'string',description:'YYYY-MM-DD date within the week (normalized to Monday; defaults to today).'},
        stock:{
          type:'object',
          description:'Map of productId -> amount on hand in product unit (g or ml, >= 0). Merged into that week’s pantry.',
          additionalProperties:{type:'number',minimum:0,maximum:1e7},
        },
        carryOverToNextWeek:{type:'boolean',description:'Compute leftover amounts for this week and write them into next week’s pantry.'},
      },
    },
    run(args,state){
      const weekStart=resolveWeek(args.week)
      assert(args.stock!==undefined||args.carryOverToNextWeek,'Provide stock and/or carryOverToNextWeek')

      const targetWeek=args.carryOverToNextWeek?dateAt(weekStart,7):weekStart
      const existing=isPlainObject(state.records['pantry:'+targetWeek])?{...state.records['pantry:'+targetWeek]}:{}
      const updated={...existing}

      if(args.carryOverToNextWeek){
        const dates=week(weekStart)
        const weekly=state.info(combine(dates.flatMap(d=>state.getPlan(d)),state.recipes),state.getStock(weekStart))
        for(const l of weekly.lines)updated[l.p.id]=l.left
      }
      if(args.stock!==undefined){
        assert(isPlainObject(args.stock),'stock must be an object mapping productId to non-negative amount')
        for(const [productId,amount] of Object.entries(args.stock)){
          assert(Object.hasOwn(state.products,productId),`Product not found: ${productId}`)
          assertNonNegativeNumber(amount,`stock.${productId}`)
          updated[productId]=amount
        }
      }

      const changes={['pantry:'+targetWeek]:updated}
      validateChanges(changes)
      const nextState=buildState({...state.records,...changes})
      const dates=week(targetWeek)
      const weekly=nextState.info(combine(dates.flatMap(d=>nextState.getPlan(d)),nextState.recipes),nextState.getStock(targetWeek))
      return {
        result:{
          weekStart:targetWeek,
          carriedOverFrom:args.carryOverToNextWeek?weekStart:null,
          updatedCount:Object.keys(updated).length,
          pantry:updated,
          weeklyCheckout:money(weekly.checkout),
        },
        changes,
      }
    },
  },
  {
    name:'update_shopping_state',
    description:'Update shopping execution state: mark products bought/unbought, reset bought checkmarks, set/clear desired pack overrides (cart:YYYY-MM-DD), and toggle always-on-hand staples (staples:always). Never transfers to AH.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      properties:{
        week:{type:'string',description:'YYYY-MM-DD date within the week (normalized to Monday; defaults to today).'},
        bought:{
          type:'object',
          description:'Map of productId -> boolean (true = required packs for this week, false = 0) or explicit pack count integer.',
          additionalProperties:{oneOf:[{type:'boolean'},{type:'integer',minimum:0,maximum:1000}]},
        },
        resetBought:{type:'boolean',description:'Uncheck all bought items for this week.'},
        cartOverrides:{
          type:'object',
          description:'Map of productId -> desired pack count integer (0..99) for cart:YYYY-MM-DD, or null to clear override.',
          additionalProperties:{oneOf:[{type:'integer',minimum:0,maximum:99},{type:'null'}]},
        },
        clearCartOverrides:{type:'boolean',description:'Clear all pack overrides in cart:YYYY-MM-DD.'},
        staples:{
          type:'object',
          description:'Map of productId -> boolean to add (true) or remove (false) from staples:always.',
          additionalProperties:{type:'boolean'},
        },
      },
    },
    run(args,state){
      const weekStart=resolveWeek(args.week)
      const dates=week(weekStart)
      const hasOp=Boolean(args.bought||args.resetBought||args.cartOverrides||args.clearCartOverrides||args.staples)
      assert(hasOp,'Provide at least one of bought, resetBought, cartOverrides, clearCartOverrides, or staples')

      const changes={}
      let weeklyLines=null
      const needWeekly=()=>{
        if(!weeklyLines){
          weeklyLines=state.info(combine(dates.flatMap(d=>state.getPlan(d)),state.recipes),state.getStock(weekStart)).lines
        }
        return weeklyLines
      }

      if(args.resetBought){
        for(const l of needWeekly())changes[`bought:${weekStart}.${l.p.id}`]=0
        for(const k of Object.keys(state.records)){
          if(k.startsWith(`bought:${weekStart}.`))changes[k]=0
        }
      }

      if(args.bought!==undefined){
        assert(isPlainObject(args.bought),'bought must be an object')
        const packMap=new Map(needWeekly().map(l=>[l.p.id,l.packs]))
        for(const [productId,val] of Object.entries(args.bought)){
          assert(Object.hasOwn(state.products,productId),`Product not found: ${productId}`)
          let count
          if(typeof val==='boolean')count=val?(packMap.get(productId)||0):0
          else{
            assert(Number.isInteger(val)&&val>=0&&val<=1000,`bought.${productId} must be a boolean or integer 0..1000`)
            count=val
          }
          changes[`bought:${weekStart}.${productId}`]=count
        }
      }

      if(args.clearCartOverrides||args.cartOverrides!==undefined){
        const nextCart=args.clearCartOverrides?{}:state.getCartOverrides(weekStart)
        if(args.cartOverrides!==undefined){
          assert(isPlainObject(args.cartOverrides),'cartOverrides must be an object')
          for(const [productId,val] of Object.entries(args.cartOverrides)){
            assert(Object.hasOwn(state.products,productId),`Product not found: ${productId}`)
            if(val===null){
              delete nextCart[productId]
            }else{
              assert(Number.isInteger(val)&&val>=0&&val<=99,`cartOverrides.${productId} must be an integer 0..99 or null`)
              nextCart[productId]=val
            }
          }
        }
        changes['cart:'+weekStart]=nextCart
      }

      if(args.staples!==undefined){
        assert(isPlainObject(args.staples),'staples must be an object')
        const nextStaples=state.getStaples()
        for(const [productId,flag] of Object.entries(args.staples)){
          assert(Object.hasOwn(state.products,productId),`Product not found: ${productId}`)
          assert(typeof flag==='boolean',`staples.${productId} must be a boolean`)
          if(flag)nextStaples[productId]=true
          else delete nextStaples[productId]
        }
        changes['staples:always']=nextStaples
      }

      validateChanges(changes)
      const nextState=buildState({...state.records,...changes})
      return {
        result:{
          weekStart,
          updatedKeys:Object.keys(changes),
          overrides:nextState.getCartOverrides(weekStart),
          staplesAlways:Object.keys(nextState.getStaples()).sort(),
        },
        changes,
      }
    },
  },
  {
    name:'log_diary',
    description:'Log one or more recipes, raw products, or remaining unlogged planned portions for a date into the food diary (log:YYYY-MM-DD) with frozen nutrition snapshots.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      properties:{
        date:{type:'string',description:'Target date YYYY-MM-DD (defaults to today).'},
        recipeId:{type:'string',description:'Single recipe ID to log.'},
        productId:{type:'string',description:'Single product ID to log.'},
        qty:{type:'number',exclusiveMinimum:0,maximum:10000,description:'Quantity (portions for recipe, g/ml for product; defaults to 1 portion or 100 g/ml).'},
        fromPlan:{type:'boolean',description:'Log only the unlogged planned portions for this date.'},
        entries:{
          type:'array',
          description:'Multiple entries to log in one call.',
          items:{
            type:'object',
            properties:{
              recipeId:{type:'string'},
              productId:{type:'string'},
              qty:{type:'number',exclusiveMinimum:0,maximum:10000},
            },
          },
        },
      },
    },
    run(args,state){
      const d=resolveDate(args.date)
      const added=[]

      if(args.fromPlan){
        const planned=state.getPlan(d)
        assert(planned.length>0,`No planned meals found for ${d}`)
        for(const m of remainingMeals(planned,state.getLog(d),state.recipes))added.push(makeSnapshot(state,m,false))
      }
      if(args.recipeId||args.productId){
        assert(!(args.recipeId&&args.productId),'Provide either recipeId or productId, not both')
        const isFood=Boolean(args.productId)
        const id=isFood?args.productId:args.recipeId
        const qty=args.qty??(isFood?100:1)
        assertPositiveNumber(qty,'qty',10000)
        added.push(makeSnapshot(state,{id,qty},isFood))
      }
      if(args.entries!==undefined){
        assert(Array.isArray(args.entries)&&args.entries.length>0,'entries must be a non-empty array')
        for(const [i,e] of args.entries.entries()){
          assert(isPlainObject(e),`entries[${i}] must be an object`)
          assert(Boolean(e.recipeId)!==Boolean(e.productId),`entries[${i}] must have exactly one of recipeId or productId`)
          const isFood=Boolean(e.productId)
          const id=isFood?e.productId:e.recipeId
          const qty=e.qty??(isFood?100:1)
          assertPositiveNumber(qty,`entries[${i}].qty`,10000)
          added.push(makeSnapshot(state,{id,qty},isFood))
        }
      }

      assert(added.length>0||args.fromPlan,'Provide recipeId, productId, entries, or fromPlan: true')
      const next=[...state.getLog(d),...added]
      assert(next.length<500,'Diary entry limit (499 per day) exceeded')
      const changes=added.length?{['log:'+d]:next}:{}
      validateChanges(changes)

      const agg=intake(next)
      return {
        result:{
          date:d,
          addedCount:added.length,
          totalEntries:next.length,
          logged:{cost:money(agg.cost),nutrition:formatIntakeNutrition(agg,{includeMicros:false})},
        },
        changes,
      }
    },
  },
  {
    name:'edit_diary_entry',
    description:'Update quantity of an existing diary entry, remove an entry by index, or clear all entries for a date.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      required:['date'],
      properties:{
        date:{type:'string',description:'Target date YYYY-MM-DD.'},
        index:{type:'integer',minimum:0,description:'0-based diary entry index to edit or remove.'},
        qty:{type:'number',exclusiveMinimum:0,maximum:10000,description:'New quantity for the entry.'},
        remove:{type:'boolean',description:'Remove the entry at index.'},
        clearDay:{type:'boolean',description:'Clear all diary entries for this date.'},
      },
    },
    run(args,state){
      const d=assertDate(args.date)
      const list=state.getLog(d)
      let next
      if(args.clearDay){
        next=[]
      }else{
        assert(Number.isInteger(args.index)&&args.index>=0&&args.index<list.length,`index out of range (0..${list.length-1})`)
        if(args.remove){
          next=list.filter((_,i)=>i!==args.index)
        }else{
          assertPositiveNumber(args.qty,'qty',10000)
          next=list.map((x,i)=>i===args.index?{...x,qty:args.qty}:x)
        }
      }
      const changes={['log:'+d]:next}
      validateChanges(changes)
      const agg=intake(next)
      return {
        result:{
          date:d,
          totalEntries:next.length,
          logged:{cost:money(agg.cost),nutrition:formatIntakeNutrition(agg,{includeMicros:false})},
        },
        changes,
      }
    },
  },
  {
    name:'manage_cook_session',
    description:'Manage a week’s cooking session (cook:YYYY-MM-DD): start from explicit batches or planned meals, start/pause/advance/rewind steps with station timers, mark shared rice/pasta bases cooked, or finish the session.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      required:['action'],
      properties:{
        action:{
          type:'string',
          enum:['start','start_step','pause_step','next_step','previous_step','complete_shared_base','complete_chicken','finish'],
          description:'Cooking session action.',
        },
        week:{type:'string',description:'YYYY-MM-DD date within the week (normalized to Monday; defaults to today).'},
        batches:{
          type:'array',
          description:'For action "start": explicit [{recipeId, portions}] batches. Defaults to planned Lunch/Dinner batches (or all planned batches if includeAllPlanned is true).',
          items:{
            type:'object',
            required:['recipeId','portions'],
            properties:{
              recipeId:{type:'string'},
              portions:{type:'number',exclusiveMinimum:0,maximum:1000},
            },
          },
        },
        chickenMethod:{type:'string',enum:['pot','air','separate'],description:'On start, poach or air-fry compatible strips together, or use individual recipes.'},
        cookedGrams:{type:'integer',minimum:1,description:'Optional total weighed yield for complete_chicken. Confirm all loads have reached 74°C before completing.'},
        includeAllPlanned:{type:'boolean',description:'For action "start" without explicit batches: include Breakfast and Snack batches too.'},
        recipeId:{type:'string',description:'Recipe ID for step actions (start_step, pause_step, next_step, previous_step).'},
        base:{type:'string',enum:['rice','wi470852','pasta'],description:'Shared base name for action "complete_shared_base".'},
        now:{type:'number',description:'Optional epoch ms timestamp for timer start.'},
      },
    },
    run(args,state){
      const weekStart=resolveWeek(args.week)
      const now=args.now??Date.now()
      assert(Number.isFinite(now),'now must be a finite timestamp')
      const action=args.action

      if(action==='finish'){
        const changes={['cook:'+weekStart]:null}
        validateChanges(changes)
        return {result:{weekStart,active:false,finished:true},changes}
      }

      if(action==='start'){
        let batchPairs
        if(args.batches!==undefined){
          assert(Array.isArray(args.batches)&&args.batches.length>0,'batches must be a non-empty array')
          const raw=args.batches.map((b,i)=>{
            assert(isPlainObject(b),`batches[${i}] must be an object`)
            assert(typeof b.recipeId==='string'&&Object.hasOwn(state.recipes,b.recipeId),`Recipe not found: ${b.recipeId}`)
            assertPositiveNumber(b.portions,`batches[${i}].portions`,1000)
            return [b.recipeId,b.portions]
          })
          batchPairs=sumItems(raw)
        }else{
          const dates=week(weekStart)
          const counts=sumItems(dates.flatMap(d=>state.getPlan(d)).map(x=>[x.id,x.qty]))
          assert(counts.length>0,`No planned meals found for week ${weekStart}`)
          batchPairs=args.includeAllPlanned?counts:counts.filter(([id])=>['Lunch','Dinner'].includes(state.recipes[id].slot))
          if(!batchPairs.length)batchPairs=counts
        }
        const method=args.chickenMethod??(state.getGeneratorPrefs().batchChicken&&chickenIds(state.recipes,state.products,batchPairs).length?'pot':'separate')
        const session=cookSession(state.recipes,state.products,batchPairs,method)
        const changes={['cook:'+weekStart]:session}
        validateChanges(changes)
        return {result:buildCookBoardView(state,weekStart,session,now),changes}
      }

      const existing=state.getCook(weekStart)
      assert(existing,`No active cooking session for week ${weekStart}`)
      const session=structuredClone(existing)

      if(action==='complete_chicken'){
        completeChicken(session,args.cookedGrams)
      }else if(action==='complete_shared_base'){
        assert(['rice','pasta','wi470852'].includes(args.base),'Unknown base')
        const rows=cookingBoard(session.recipes,session.batches,session.progress)
        const group=sharedBases(rows).find(([b])=>b===args.base)?.[1]
        assert(group&&group.length>1,`No untouched shared ${args.base} base available`)
        for(const row of group)session.progress[row.id]={step:1,end:0,active:false}
      }else{
        const id=args.recipeId
        assert(typeof id==='string'&&Object.hasOwn(session.recipes,id),`Recipe not in active cooking session: ${id}`)
        const rows=cookingBoard(session.recipes,session.batches,session.progress)
        const row=rows.find(r=>r.id===id)
        assert(!session.chicken?.ids.includes(id)||session.chicken.done,'Complete the shared chicken first')
        const steps=workflow(session.recipes[id])
        const prev=session.progress[id]||{step:0,end:0,active:false}
        const at=Math.min(steps.length,Math.max(0,prev.step||0))

        if(action==='start_step'){
          assert(at<steps.length,`Recipe "${id}" has already completed all steps`)
          assert(!row.busy,`Station ${row.current.station} is currently busy`)
          const mins=steps[at]?.minutes
          session.progress[id]={step:at,active:true,end:mins?now+mins*60000:0}
        }else if(action==='pause_step'){
          session.progress[id]={step:at,active:false,end:0}
        }else if(action==='next_step'){
          session.progress[id]={step:Math.min(steps.length,at+1),active:false,end:0}
        }else if(action==='previous_step'){
          session.progress[id]={step:Math.max(0,at-1),active:false,end:0}
        }else{
          throw new Error(`Unknown cook action: ${action}`)
        }
      }

      const changes={['cook:'+weekStart]:session}
      validateChanges(changes)
      return {result:buildCookBoardView(state,weekStart,session,now),changes}
    },
  },
  {
    name:'update_preferences',
    description:'Update display preferences (layout, default recipe sort order, discount suggestions), weekly planner defaults (budget, maxMinutes, kcal, protein, minRating, preferred/excluded foods), and/or start week.',
    annotations:{readOnlyHint:false},
    inputSchema:{
      type:'object',
      properties:{
        display:{
          type:'object',
          properties:{
            layout:{type:'string',enum:['Grid','List']},
            order:{type:'string',enum:sorts},
            discounts:{type:'boolean'},
          },
        },
        generator:{
          type:'object',
          properties:{
            budget:{type:'number',exclusiveMinimum:0,maximum:10000},
            maxMinutes:{type:'number',exclusiveMinimum:0,maximum:1440},
            kcal:{type:'number',minimum:0,maximum:20000},
            protein:{type:'number',minimum:0,maximum:1000},
            batchChicken:{type:'boolean'},
            useValue:{type:'boolean'},
            usePacks:{type:'boolean'},
            minRating:{type:'integer',minimum:0,maximum:5},
            preferred:{type:'array',items:{type:'string'}},
            excluded:{type:'array',items:{type:'string'}},
          },
        },
        startWeek:{type:'string',description:'Start week date YYYY-MM-DD (normalized to Monday).'},
      },
    },
    run(args,state){
      assert(args.display!==undefined||args.generator!==undefined||args.startWeek!==undefined,'Provide at least one of display, generator, or startWeek')
      const changes={}

      if(args.display!==undefined){
        assert(isPlainObject(args.display),'display must be an object')
        const next={...state.getDisplayPrefs()}
        if(args.display.layout!==undefined){
          assert(args.display.layout==='Grid'||args.display.layout==='List','layout must be "Grid" or "List"')
          next.layout=args.display.layout
        }
        if(args.display.order!==undefined){
          assert(sorts.includes(args.display.order),`Invalid order: ${args.display.order}`)
          next.order=args.display.order
        }
        if(args.display.discounts!==undefined){
          assert(typeof args.display.discounts==='boolean','discounts must be a boolean')
          next.discounts=args.display.discounts
        }
        changes['prefs:display']=next
      }

      if(args.generator!==undefined){
        assert(isPlainObject(args.generator),'generator must be an object')
        const next={...state.getGeneratorPrefs()}
        if(args.generator.budget!==undefined)next.budget=assertPositiveNumber(args.generator.budget,'generator.budget',10000)
        if(args.generator.maxMinutes!==undefined)next.maxMinutes=assertPositiveNumber(args.generator.maxMinutes,'generator.maxMinutes',1440)
        if(args.generator.kcal!==undefined)next.kcal=assertNonNegativeNumber(args.generator.kcal,'generator.kcal',20000)
        if(args.generator.protein!==undefined)next.protein=assertNonNegativeNumber(args.generator.protein,'generator.protein',1000)
        if(args.generator.batchChicken!==undefined){
          assert(typeof args.generator.batchChicken==='boolean','Invalid batchChicken')
          next.batchChicken=args.generator.batchChicken
        }
        if(args.generator.useValue!==undefined){
          assert(typeof args.generator.useValue==='boolean','Invalid useValue')
          next.useValue=args.generator.useValue
        }
        if(args.generator.usePacks!==undefined){
          assert(typeof args.generator.usePacks==='boolean','Invalid usePacks')
          next.usePacks=args.generator.usePacks
        }
        if(args.generator.minRating!==undefined){
          assert(Number.isInteger(args.generator.minRating)&&args.generator.minRating>=0&&args.generator.minRating<=5,'generator.minRating must be an integer 0..5')
          next.minRating=args.generator.minRating
        }
        if(args.generator.preferred!==undefined){
          assert(Array.isArray(args.generator.preferred)&&args.generator.preferred.every(isId),'generator.preferred must be an array of valid IDs')
          next.preferred=[...new Set(args.generator.preferred)]
        }
        if(args.generator.excluded!==undefined){
          assert(Array.isArray(args.generator.excluded)&&args.generator.excluded.every(isId),'generator.excluded must be an array of valid IDs')
          next.excluded=[...new Set(args.generator.excluded)]
        }
        assert(!next.preferred.some(x=>next.excluded.includes(x)),'A food cannot be in both preferred and excluded')
        changes['prefs:generator']=next
      }

      if(args.startWeek!==undefined){
        changes['start:week']=monday(assertDate(args.startWeek,'startWeek'))
      }

      validateChanges(changes)
      const nextState=buildState({...state.records,...changes})
      return {
        result:{
          display:nextState.getDisplayPrefs(),
          generator:nextState.getGeneratorPrefs(),
          startWeek:nextState.startWeek,
        },
        changes,
      }
    },
  },
]

const HANDLERS=new Map(TOOL_SPECS.map(t=>[t.name,t]))

export const tools=TOOL_SPECS.map(({name,description,inputSchema,annotations})=>({
  name,
  description,
  inputSchema,
  annotations:{readOnlyHint:Boolean(annotations.readOnlyHint)},
}))

export function execute(name,args={},records={}){
  const spec=HANDLERS.get(name)
  assert(spec,`Unknown tool: ${name}`)
  const cleanArgs=args==null?{}:args
  assert(isPlainObject(cleanArgs),'args must be a plain object')
  const state=buildState(records)
  const out=spec.run(cleanArgs,state)
  if(spec.annotations.readOnlyHint||!out.changes||Object.keys(out.changes).length===0){
    return {result:out.result}
  }
  return {result:out.result,changes:out.changes}
}
