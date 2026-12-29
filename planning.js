import {sumItems,ingredientFamily} from './model.js'
import {basketLines,basketEstimate,sku} from './basket.js'

// Use the generic ingredient for alternative packs. Durable staples carry a
// smaller penalty so an unfinished bottle doesn't outweigh several fresh foods.
const fresh=new Set('chicken pepper yogurt lime spring zucchini cucumber tomato spinach cottage feta lemon wok ham bread mozzarella mushroom banana quark avocado beef mixedmince pork'.split(' '))
export const surplusWeight=id=>fresh.has(id)?1:0.15

export function unusedPacks(lines){
 const items=lines.filter(x=>x.packs>0&&x.left>0).map(({p,left})=>({
  id:p.id,quantity:left,unit:p.unit,value:left*p.price/p.size,fresh:fresh.has(p.generic||p.id)
 })).sort((a,b)=>Number(b.fresh)-Number(a.fresh)||b.value-a.value)
 const total=items.reduce((s,x)=>s+x.value,0)
 return {items,total:Math.round(total*100)/100}
}

// Only count packs selected for purchase or already in hand. A skipped product
// isn't inventory. Reserve the rest of the week's meals before pricing additions.
export function planSupply({products,stock,needed,released=[],cart=[],overrides={},always={},bought=()=>0}){
 const options={products,cart,overrides,always,bought}
 function line(id,q){
  const p=products[id],have=stock[id]||0
  return {p,q,packs:Math.max(0,Math.ceil((q-have)/p.size-1e-10))}
 }
 const reserved=new Map(sumItems(needed))
 const base=basketLines({...options,lines:[...reserved].map(([id,q])=>line(id,q))})
 const byId=new Map(base.map(x=>[x.id,x]))
 // Release the old meal for pricing, but compare a swap against the
 // original order, including any packs shared by the two dishes.
 const original=released.length?basketLines({...options,lines:sumItems([...needed,...released]).map(([id,q])=>line(id,q))}):base
 const before=new Map(original.map(x=>[x.id,x]))
 const total=basketEstimate(original).total
 const offset=basketEstimate(base).total-total
 const inCart=new Map(cart.map(x=>[x.sku,x.quantity]))
 const free={}
 const available=x=>x.coveredPacks*x.size+(stock[x.id]||0)-x.needed
 for(const [id,p] of Object.entries(products)){
  const present=before.get(id)
  const amount=present?present.coveredPacks*p.size+(stock[id]||0)-(reserved.get(id)||0):(stock[id]||0)+Math.max(inCart.get(sku(p))||0,bought(id))*p.size
  if(amount>1e-6)free[id]=amount
 }
 function estimate(items,qty){
  const used=[],added=[],short=[]
  let covered=0,credit=0,delta=offset
  const amounts=sumItems(items.map(([id,n])=>[id,n*qty]))
  const lines=amounts.map(([id,q])=>line(id,q+(reserved.get(id)||0)))
  for(const x of basketLines({...options,lines,overrides:Object.fromEntries(lines.filter(({p})=>Object.hasOwn(overrides,p.id)).map(({p})=>[p.id,overrides[p.id]]))})){
   const id=x.id,p=products[id],prior=byId.get(id)
   const q=x.needed-(reserved.get(id)||0),take=Math.min(q,free[id]||0)
   if(take>0){
    used.push({id,q:take})
    credit+=take*p.price/p.size*surplusWeight(p.generic||id)
    if(take+1e-6>=q)covered++
   }
   const extra=x.delta-(before.get(id)?.delta||0)
   if(extra>0)added.push({id,packs:extra})
   if(available(x)<-1e-6)short.push(id)
   delta+=x.extra-(prior?.extra||0)
  }
  return {used,added,short,covered,count:amounts.length,credit,delta:Math.round(delta*100)/100}
 }
 return {products,free,estimate,total}
}

export function matchMeals(supply,recipes,{qty=1,ingredient,omit,excluded=[]}={}){
 const skip=new Set(excluded),matches=[]
 for(const r of recipes){
  if(omit===r.id||r.items.some(([id])=>{
   const food=supply.products[id].generic||id
   return skip.has(id)||skip.has(food)||skip.has(ingredientFamily(food))||(food==='mixedmince'&&(skip.has('pork')||skip.has('beef')))
  }))continue
  const fit=supply.estimate(r.items,qty)
  if(!fit.used.length||ingredient&&!fit.used.some(x=>x.id===ingredient))continue
  matches.push({id:r.id,...fit})
 }
 return matches.sort((a,b)=>a.short.length-b.short.length||a.delta-b.delta||
  b.covered/b.count-a.covered/a.count||b.credit-a.credit)
}

export function menuSnapshot(name,days){
 return {name:name.trim(),days:days.map(list=>list.map(({id,qty})=>({id,qty})))}
}

const starches=['rice','udon','mie','pasta','potato','sweetpotato','tortilla','couscous','bread','oats']
const flavours=['peanutbutter','pesto','curry','shawarma','teriyaki','bang','balsamic','soy','cumin','lemon','lime','paprika','oregano','ginger','honey','banana','cinnamon']
const proteins=['chicken','mixedmince','beef','pork','pollock','egg','ham']
export function signature(foods){
 return {starch:starches.find(k=>foods.has(k)),flavour:flavours.find(k=>foods.has(k)),meat:proteins.find(k=>foods.has(k))}
}

// Non-positive so the planner's branch-and-bound upper estimates stay valid.
export function pairPenalty(a,b){
 const sameBase=a.starch&&a.starch===b.starch
 const sameTaste=a.flavour&&a.flavour===b.flavour
 const extraMeat=a.meat&&b.meat&&a.meat!==b.meat
 return -(extraMeat?2:0)-(sameTaste?(sameBase?6:3):sameBase?1:0)
}
