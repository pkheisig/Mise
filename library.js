import micro from './public/micros.json' with {type:'json'}
import {macros} from './model.js'
export const nutrients={...macros,...micro.fields}
export const metrics=Object.fromEntries(Object.entries(nutrients).flatMap(([k,[name]])=>[['Most '+name.toLowerCase(),[k,-1]],['Least '+name.toLowerCase(),[k,1]]]))
export const sorts=['Default','Balance score','Highest rated','Quickest','Lowest cost','Highest cost','Protein per €','Fewest ingredients','Newest',...Object.keys(metrics),'Lowest calories']
const veg=new Set('broccoli pepper edamame spring zucchini onion cucumber tomato spinach wok beans corn carrot peas mushroom chickpeas passata lentils avocado'.split(' '))
export function balance(t){
 if(['kcal','protein','fiber','salt'].some(k=>!Number.isFinite(t.n[k])||t.missing[k])||!t.n.kcal)return null
 const f=500/t.n.kcal,plants=t.lines.reduce((g,{p,q})=>g+(veg.has(p.generic||p.id)?q:0),0)
 const points=[t.n.protein*f/25,t.n.fiber*f/6,plants*f/150,2-t.n.salt*f]
 return Math.round(25*points.reduce((s,x)=>s+Math.min(1,Math.max(0,x)),0))
}
export function rankValue(sort,r,t,rated){
 const key=metrics[sort]?.[0]
 if(key)return t.n[key]??null
 if(sort==='Balance score')return balance(t)
 if(sort==='Protein per €')return t.cost>0&&Number.isFinite(t.n.protein)?t.n.protein/t.cost:null
 return {'Highest rated':rated(r.id),Quickest:r.minutes,'Lowest cost':t.cost,'Highest cost':t.cost,'Fewest ingredients':r.items.length,'Lowest calories':t.n.kcal}[sort]??null
}
export const limits={
 minutes:'Max minutes',price:'Max €/portion',protein:'Min protein (g)',fiber:'Min fibre (g)',minKcal:'Min kcal',maxKcal:'Max kcal',ingredients:'Max ingredients',rating:'Min stars'
}
export const appliances={'Air fryer':/air[- ]?fr/i,'Rice cooker':/rice cooker/i,'Stovetop':/pan[- ]?fr|pot\b|skillet|boil|sauté|simmer|cook (?:the )?pasta/i,'Microwave':/microwave/i}
export const names={beef:'Ground beef',mixedmince:'Pork & beef mince',pork:'Lean pork',pollock:'Alaska pollock (fish)',sweetpotato:'Sweet potato',cottage:'Cottage cheese',spring:'Spring onion',peanutbutter:'Peanut butter',coconutmilk:'Coconut milk',wok:'Wok vegetables',bang:'Bang bang sauce',soy:'Soy sauce',oil:'Olive oil',nuts:'Mixed nuts',bread:'Sourdough',beans:'Black beans',pepper:'Bell pepper',peanut:'Peanuts'}
export const foodName=p=>names[p.id]||(/^[a-z]+$/.test(p.id)?p.id[0].toUpperCase()+p.id.slice(1):p.name)
export function selectRecipes({recipes,products,info,rated,saved,filters:f={},slot='All',query='',sort='Default'}){
 const words=query.trim().toLowerCase().split(/\s+/)
 const list=[]
 for(const r of Object.values(recipes)){
  if(slot!=='All'&&(slot==='Saved'?!saved(r.id):slot!==r.slot))continue
  if(f.minutes&&r.minutes>f.minutes||f.ingredients&&r.items.length>f.ingredients||f.rating&&rated(r.id)<f.rating)continue
  if(f.appliance&&appliances[f.appliance]&&!appliances[f.appliance].test(r.steps.join(' ')))continue
  const keys=new Set(r.items.flatMap(([k])=>[k,products[k]?.generic||k]))
  if(keys.has('mixedmince')){keys.add('beef');keys.add('pork')}
  if(f.include?.some(k=>!keys.has(k))||f.exclude?.some(k=>keys.has(k)))continue
  if(words[0]){
   const hay=[r.title,r.slot,...Array.from(keys,k=>k+' '+(products[k]?foodName(products[k])+' '+products[k].name:''))].join(' ').toLowerCase()
   if(!words.every(w=>hay.includes(w)))continue
  }
  const t=info(r.items)
  if(f.price&&t.cost>f.price+1e-8||f.inStock&&t.lines.some(x=>x.packs))continue
  if([['protein','protein'],['fiber','fiber'],['minKcal','kcal'],['maxKcal','kcal']].some(([k,n])=>f[k]&&(t.missing[n]||t.n[n]==null||(k==='maxKcal'?t.n[n]>f[k]:t.n[n]<f[k]))))continue
  list.push([r,t])
 }
 const metric=metrics[sort],dir=metric?.[1]??(['Quickest','Lowest cost','Fewest ingredients','Lowest calories'].includes(sort)?1:-1)
 if(sort==='Newest')list.reverse()
 else if(sorts.includes(sort)&&sort!=='Default'){
  const rank=new Map(list.map(([r,t])=>{
   const n=rankValue(sort,r,t,rated)
   return [r.id,[n==null?2:metric&&t.missing[metric[0]]?1:0,n*dir]]
  }))
  list.sort(([a],[b])=>rank.get(a.id)[0]-rank.get(b.id)[0]||rank.get(a.id)[1]-rank.get(b.id)[1])
 }
 return list
}
export function swapOffers(lines,products){
 const used=new Set(lines.map(l=>l.p.id)),offers=[]
 for(const l of lines){
  if(!l.packs||l.have)continue
  const generic=l.p.generic||l.p.id
  const choices=Object.values(products).filter(p=>!used.has(p.id)&&p.unit===l.p.unit&&(p.generic||p.id)===generic&&p.price>0)
  const cost=p=>p.price*Math.ceil(l.q/p.size-1e-10)
  choices.sort((a,b)=>cost(a)-cost(b))
  if(choices.length&&cost(choices[0])<cost(l.p)-.005)offers.push({from:l.p.id,to:choices[0].id,saving:+(cost(l.p)-cost(choices[0])).toFixed(2)})
 }
 return offers
}
