import {signature} from './planning.js'
import {ingredientFamily,vegetables} from './model.js'
import {compatible} from './batch.js'
import {balance} from './library.js'

const mains=new Set(['Lunch','Dinner'])
const cupboard=new Set(['oil','sunflower','garlic','paprika','cumin','oregano','ginger','sesame','honey','soy','shawarma'])
function profile(r,products){
 const keys=new Set(r.items.map(([k])=>k))
 const foods=new Set([...keys].map(k=>products[k]?.generic||k))
 const spec=signature(foods)
 const base=[...keys].find(k=>(products[k]?.generic||k)===spec.starch)
 const veg=new Set([...foods].filter(k=>vegetables.has(k)).map(ingredientFamily))
 const pan=/\b(pan|skillet|sear|stir[- ]fry|brown)\b/i.test(r.steps.join(' '))
 return {...spec,keys,foods,base,veg,pan,main:mains.has(r.slot),chicken:compatible(r,products),edition:r.original||r.id}
}

// Each planned dish counts once, even when it fills four days. A selected
// recipe is the primary match. Other planned meals contribute variety.
export function rankPairs({list,products,planned=[],anchor,omit,prefs={},rated,saved}){
 const context=[...new Map(planned.map(r=>[r.id,r])).values()].map(r=>profile(r,products))
 const focus=anchor&&profile(anchor,products)
 const skip=new Set(prefs.excluded)
 const candidates=[]
 for(const [r,t] of list){
  if(r.id===omit)continue
  const c=profile(r,products)
  if(focus&&(focus.edition===c.edition||focus.main!==c.main))continue
  if(r.minutes>prefs.maxMinutes||rated(r.id)<prefs.minRating)continue
  if([...c.keys].some(k=>skip.has(k))||[...c.foods].some(k=>skip.has(k)||skip.has(ingredientFamily(k)))||
    (c.foods.has('mixedmince')&&(skip.has('beef')||skip.has('pork'))))continue
  if(prefs.batchChicken&&c.main&&!c.chicken)continue
  const repeats=context.some(p=>p.edition===c.edition)
  if(repeats&&focus)continue
  const related=context.filter(p=>p.main===c.main)
  const refs=focus?[focus]:related
  const chicken=c.chicken&&refs.some(p=>p.chicken)
  const base=c.base&&refs.some(p=>p.base===c.base)
  const overlap=[...c.keys].filter(k=>!cupboard.has(k)&&k!==c.base&&k!=='chicken'&&refs.some(p=>p.keys.has(k)))
  const others=focus?[focus,...related.filter(p=>p.edition!==focus.edition)]:related
  const different=c.flavour&&others.every(p=>p.flavour!==c.flavour)
  const newVeg=[...c.veg].filter(k=>others.every(p=>!p.veg.has(k))).length
  const extraPan=c.pan&&!chicken
  const variant=others.some(p=>c.starch&&c.starch===p.starch&&c.flavour&&c.flavour===p.flavour)
  const score=(chicken?16:0)+(base?6:0)+Math.min(6,overlap.length*2)+(different?6:0)+Math.min(4,newVeg*2)
   -(variant?12:0)-(extraPan?6:0)-(repeats?100:0)+(saved(r.id)?3:0)
   +(rated(r.id)?(rated(r.id)-3)*3:0)+(balance(t)??0)/12-r.minutes/6-t.cost/2
  const reason=repeats?'Already planned':chicken?(base&&['rice','pasta'].includes(c.starch)?'Share chicken & '+c.starch:'Share chicken prep')
   :base?'Same base':overlap.length?overlap.length+' shared ingredient'+(overlap.length===1?'':'s')
   :newVeg?'Different vegetables':!extraPan?'No pan step':'Different dish'
  candidates.push({r,t,score,reason,flavour:c.flavour,starch:c.starch})
 }
 candidates.sort((a,b)=>b.score-a.score||a.r.minutes-b.r.minutes||a.r.id.localeCompare(b.r.id))
 // Only diversify close matches. A weaker option shouldn't displace a
 // strong recommendation just because it has an uncommon seasoning.
 const picks=[]
 while(picks.length<3&&candidates.length){
  const first=candidates[0]
  const changeBase=picks.length===2&&picks[0].starch===picks[1].starch
  const index=candidates.findIndex(x=>x.score>=first.score-9&&
   (!changeBase||x.starch!==picks[0].starch)&&
   !picks.some(p=>(p.flavour||p.starch)===(x.flavour||x.starch)))
  picks.push(candidates.splice(Math.max(0,index),1)[0])
 }
 return picks.concat(candidates)
}
