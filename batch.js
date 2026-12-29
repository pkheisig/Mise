import originals from './public/recipes.json' with {type:'json'}
import {withValues} from './value.js'
import {sumItems} from './model.js'

// Only substitute methods for known dishes. A photo or title edit is fine,
// but an edited ingredient or step may change how raw meat must be handled.
const known=new Map(withValues(originals).map(r=>[r.id,r]))
function unchanged(r){
 const base=known.get(r.id)
 return base&&base.slot===r.slot&&JSON.stringify(base.items)===JSON.stringify(r.items)&&JSON.stringify(base.steps)===JSON.stringify(r.steps)
}
export function compatible(r,products){
 const chicken=products.chicken
 return !!r&&['Lunch','Dinner'].includes(r.slot)&&r.items.some(([k])=>k==='chicken')&&
  chicken?.unit==='g'&&chicken.url?.includes('/wi531832/')&&unchanged(r)
}
export function batchBook(recipes,products){
 return Object.fromEntries(Object.entries(recipes).filter(([,r])=>{
  if(['Lunch','Dinner'].includes(r.slot))return compatible(r,products)
  return unchanged(r)&&!r.items.some(([id])=>['egg','ham'].includes(id))&&!/\bpan\b|fry|skillet/i.test(r.steps.join(' '))
 }))
}

export function chickenIds(recipes,products,batches){
 return batches.filter(([id])=>compatible(recipes[id],products)).map(([id])=>id)
}

export function chickenSplit(recipes,batches,ids,cooked=null){
 const parts=batches.filter(([id])=>ids.includes(id)).map(([id,q])=>{
  const r=recipes[id]
  return {id,title:r.title,portions:q,rawGrams:+(r.items.find(([k])=>k==='chicken')[1]*q).toFixed(4)}
 })
 const rawGrams=+parts.reduce((s,x)=>s+x.rawGrams,0).toFixed(4)
 let cumulative=0,assigned=0
 for(const part of parts){
  cumulative+=part.rawGrams
  part.percent=+(100*part.rawGrams/rawGrams).toFixed(1)
  if(cooked){
   // Round cumulative shares so the displayed amounts add up to the weighed yield.
   const end=Math.round(cooked*cumulative/rawGrams)
   part.cookedGrams=end-assigned
   assigned=end
  }
 }
 return {rawGrams,portions:+parts.reduce((s,x)=>s+x.portions,0).toFixed(2),parts}
}
export function prepSummary(recipes,products,meals){
 const batches=sumItems(meals.map(x=>[x.id,x.qty]))
 return chickenSplit(recipes,batches,chickenIds(recipes,products,batches))
}

const heatCheck='Check several thick strips in every load with a food thermometer. Cook to at least 74°C throughout. Use clean utensils and a clean tray.'
export const methods={
 pot:'Separate the strips in a wide pot and cover with water. Bring to a gentle simmer. Keep the strips submerged and loosely spaced. Work in loads if needed. Drain after checking the temperature.',
 air:'Arrange strips in a single layer. Follow your air fryer’s poultry setting and turn halfway. Work in loads without crowding the basket.'
}
export const storage='Cool promptly in shallow portions. Refrigerate at 4°C or freeze within 2 hours. Freeze anything for after day two. Thaw in the fridge and reheat once to 74°C.'
export function chickenView(session){
 const c=session.chicken
 if(!c)return null
 return {...chickenSplit(session.recipes,session.batches,c.ids,c.cooked),method:c.method,done:c.done,cooked:c.cooked,
  instructions:[methods[c.method],heatCheck],storage:storage+(c.ids.some(id=>session.recipes[id].items.some(([k])=>k==='rice'||k==='wi470852'))?' Cool rice within 1 hour and eat within 24 hours or freeze.':'')}
}
export function completeChicken(session,cooked){
 const c=session.chicken
 if(!c||c.done)throw Error('No pending chicken batch')
 if(cooked!=null&&(!Number.isSafeInteger(cooked)||cooked<=0||cooked>chickenView(session).rawGrams))
  throw Error('Check cooked weight')
 c.cooked=cooked??null
 c.done=true
}

const bases={
 rice:'Cook rice in the rice cooker.',
 wi470852:'Cook rice in the rice cooker.',
 pasta:'Cook pasta according to the packet.',
 couscous:'Prepare couscous according to the packet.',
 udon:'Heat the udon according to the packet.',
 mie:'Boil the mie according to the packet and drain.',
 tortilla:'Warm the tortillas in the microwave just before serving.',
 potato:'Steam diced potatoes in a covered microwave-safe dish with a splash of water until tender.',
 sweetpotato:'Steam diced sweet potato in a covered microwave-safe dish with a splash of water until tender.'
}
const steam={broccoli:'broccoli',carrot:'thinly sliced carrots',zucchini:'zucchini',pepper:'diced pepper',onion:'sliced onion',mushroom:'sliced mushrooms',wok:'stir-fry vegetables',spinach:'spinach',peas:'peas',edamame:'edamame','frozen-spinach':'frozen spinach','frozen-pepper':'frozen peppers'}
const sauce={soy:'soy sauce',teriyaki:'teriyaki',peanutbutter:'peanut butter',honey:'honey',ginger:'grated ginger',garlic:'garlic powder',paprika:'paprika',oregano:'oregano',cumin:'cumin',shawarma:'shawarma seasoning',pesto:'pesto',lemon:'lemon juice',lime:'lime juice',balsamic:'balsamic glaze',oil:'olive oil',sunflower:'sunflower oil'}
const simmer={passata:'passata','tinned-tomato':'chopped tomatoes',coconutmilk:'coconut milk',curry:'curry paste'}
const rinse={chickpeas:'chickpeas',lentils:'lentils',beans:'black beans',corn:'corn'}
const fresh={tomato:'diced tomato',cucumber:'cucumber',avocado:'fresh avocado',spring:'spring onion',sesame:'sesame',peanut:'peanuts',nuts:'nuts',feta:'feta',mozzarella:'mozzarella',cheddar:'cheddar',yogurt:'yogurt',cottage:'cottage cheese',bang:'bang bang sauce'}
const list=new Intl.ListFormat('en',{type:'conjunction'})
// Compose a separate finish for each dish from the actual ingredient list.
// No uncooked meat enters these steps, including when a session is resumed.
export function finishSteps(items){
 const keys=items.map(([id])=>id)
 const names=group=>list.format(keys.map(k=>group[k]).filter(Boolean))
 const starch=keys.find(k=>bases[k])
 const steps=[bases[starch]]
 if(names(steam))steps.push('Steam '+names(steam)+' in a microwave-safe dish with a vented cover. Follow packet directions for frozen vegetables. Drain.')
 if(names(rinse))steps.push('Drain and rinse the cooked '+names(rinse)+'.')
 if(names(simmer))steps.push('Simmer '+names(simmer)+' in the pot until hot and slightly thickened. Follow packet instructions for curry paste.')
 const dressing=names(sauce)
 const coat=['olive oil','sunflower oil'].includes(dressing)
  ?'Drizzle '+dressing+' over your share of cooked chicken.'
  :'Whisk '+dressing+(keys.includes('peanutbutter')?' with a little hot water':'')+'. Coat your share of cooked chicken.'
 const top=names(fresh)
 steps.push(coat+' Combine with the prepared ingredients.'+(top?' Add '+top+' at serving time.':''))
 return steps
}

export function cookSession(recipes,products,batches,method='separate'){
 const ids=method==='separate'?[]:chickenIds(recipes,products,batches)
 if(method!=='separate'&&(!Object.hasOwn(methods,method)||!ids.length))throw Error('No compatible chicken batch')
 const snapshots=Object.fromEntries(batches.map(([id])=>{
  const {title,items,steps,keep}=recipes[id]
  return [id,{title,items:items.map(([k,q])=>[k,q]),steps:ids.includes(id)?finishSteps(items):[...steps],keep:keep||''}]
 }))
 return {recipes:snapshots,batches,progress:{},...(ids.length?{chicken:{ids,method,done:false,cooked:null}}:{})}
}
