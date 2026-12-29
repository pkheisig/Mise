// The fixed menu shares six packs of strips and splits rice and pasta
// between lunch and dinner. The planner can pick other combinations.
export const valueWeek=i=>[
 'new-cottage-cucumber-lemon-toast',
 i<4?'new-ginger-chicken-edamame-rice':'tomato-mozzarella',
 i<4?'pesto-pasta':'new-chicken-broccoli-peanut-rice',
 'banana-oats'
].map(id=>({id:'value-'+id,qty:1}))

// Separate recipe IDs keep saved menus, cooking steps and existing shopping lists intact.
const coldSpinach=new Set(['shawarma','texmex','fajita-wrap','new-chicken-avocado-corn-wrap'])
const freshPepper=new Set(['shawarma-couscous'])
const substitutions={rice:'wi470852',oil:'sunflower',passata:'tinned-tomato',spinach:'frozen-spinach',pepper:'frozen-pepper',udon:'mie'}
const versions={
 'lime-avocado':['Lime Chicken Bowl',{couscous:95,cucumber:100,carrot:90,cumin:2,lime:12,beans:110,avocado:45,yogurt:60},
  'Prepare couscous according to the packet. Rinse the beans, dice the cucumber and grate the carrot. Stir cumin and lime into the yogurt. Pack the chicken, couscous and beans separately from the vegetables and dressing. Slice the avocado just before serving.'],
 'new-chicken-sweet-potato-black-bean-bowl':['Sweet Potato & Black Bean Chicken Bowl',{sweetpotato:200,beans:125,'frozen-pepper':90,peas:90,yogurt:70,cumin:2},
  'Cube the sweet potato and air-fry at 200°C for 18–22 minutes until tender. Cook the frozen peppers and peas according to their packets. Toast the cumin in the chicken pan, then add the vegetables and rinsed beans. Warm through and serve with sweet potato, chicken and yogurt.'],
 'new-balsamic-chicken-potato-bowl':['Balsamic Chicken Potato Bowl',{potato:350,'tinned-tomato':125,mushroom:85,'frozen-spinach':100,balsamic:15,mozzarella:45},
  'Air-fry diced potatoes at 200°C for 18–22 minutes until tender. Cook the frozen spinach according to the packet and drain. Brown the mushrooms in the chicken pan. Reduce the tomatoes to a thick sauce and stir in the spinach and balsamic. Top the potatoes with chicken, sauce and mozzarella.'],
 'new-soy-chicken-sweet-potato-bowl':['Soy Chicken Sweet Potato Bowl',{sweetpotato:220,broccoli:150,peas:110,carrot:85,soy:15,sesame:6},
  'Air-fry diced sweet potato at 200°C for 18–22 minutes until tender. Cook the peas and broccoli according to their packets. Stir-fry thin carrot strips in the chicken pan. Toss with the greens, chicken and soy, then serve over sweet potato and scatter with sesame.'],
 'new-cottage-cucumber-lemon-toast':['Cucumber Cottage Toast',{bread:110,cottage:160,cucumber:100},
  'Toast the bread until crisp. Spread with cottage cheese, then top with thin ribbons of cucumber.'],
 'banana-oats':['Peanut Butter Banana Oats',{oats:105,quark:220,banana:85,peanutbutter:40},
  'Stir the oats into the quark with a splash of water and chill overnight. Mash half the banana into the oats, swirl in peanut butter and slice the rest on top.'],
 'new-creamy-chicken-broccoli-pasta':['Creamy Pesto Chicken Pasta',{pasta:120,broccoli:150,peas:90,cottage:80,pesto:22},
  'Cook the pasta, broccoli and peas according to their packets. Reserve some pasta water, then drain. Mash cottage cheese with pesto and a splash of the hot water. Toss with the chicken, pasta and vegetables off the heat.'],
 'new-chicken-broccoli-mozzarella-pasta':['Tomato Pesto Chicken Fusilli',{pasta:120,broccoli:160,'tinned-tomato':130,pesto:22},
  'Cook the pasta and broccoli according to their packets. Simmer the tomatoes in the chicken pan until thick. Toss with pasta, broccoli and chicken. Swirl in the pesto off the heat.'],
 'new-peanut-chicken-broccoli-noodles':['Peanut Chicken Mie',{mie:110,broccoli:150,peas:90,peanutbutter:28,soy:12},
  'Boil the mie according to the packet and reserve some cooking water. Cook the broccoli and peas as directed on the packets. Whisk the peanut butter with soy and enough hot water to make a glossy sauce. Toss with the chicken, vegetables and noodles.'],
 'new-chicken-chickpea-tomato-pot':['Cumin Chicken & Chickpea Couscous',{couscous:95,'tinned-tomato':170,'frozen-spinach':90,chickpeas:85,cumin:2},
  'Prepare the couscous and frozen spinach according to their packets. Toast the cumin in the chicken pan. Add the tomatoes and drained chickpeas, then simmer for 5 minutes. Fold in the spinach and chicken and serve over the couscous.'],
 'new-ginger-chicken-edamame-rice':['Soy Chicken & Pea Rice',{wi470852:115,peas:120,broccoli:130,soy:14},
  'Cook rice according to the packet in the rice cooker. Cook peas and broccoli according to their packets. Brown the broccoli in the chicken pan, then add soy and a splash of water. Toss with chicken and peas, then spoon over rice.'],
 'new-chicken-broccoli-peanut-rice':['Peanut Chicken & Broccoli',{wi470852:100,broccoli:160,peas:80,peanutbutter:25,soy:14},
  'Cook rice in the rice cooker. Cook the broccoli and peas according to the packets. Whisk peanut butter with soy and hot water until glossy. Toss with the chicken and vegetables and serve over the rice.'],
 'pesto-pasta':['Spinach Pesto Chicken Fusilli',{pasta:120,'frozen-spinach':150,'tinned-tomato':125,pesto:22},
  'Cook pasta according to the packet. Cook the frozen spinach as directed and drain well. Reduce the tomatoes in the pan until jammy. Toss in the chicken, spinach and pasta, then fold in pesto.'],
 'tomato-mozzarella':['Tomato Chicken & Cottage Cheese Pasta',{pasta:120,'tinned-tomato':160,'frozen-spinach':100,cottage:75},
  'Cook pasta and frozen spinach separately according to their packets. Drain. Simmer the tomatoes in the chicken pan until thick, then add spinach, chicken and pasta. Finish with cottage cheese off the heat.']
}
const chickenStep='Pan-fry the chicken strips in the oil in a single layer, turning until the thickest strips reach 74°C. Use clean utensils to transfer to a plate.'
function version(r){
 const spec=Object.hasOwn(versions,r.id)?versions[r.id]:null
 if(!spec&&!['Lunch','Dinner'].includes(r.slot))return
 const id='value-'+r.id
 const common={...r,id,original:r.id,image:r.image||r.id+'.jpg'}
 if(spec){
  const [title,ingredients,method]=spec
  const main=r.items.some(([k])=>k==='chicken')
  return {...common,title,items:Object.entries(main?{chicken:150,sunflower:10,...ingredients}:ingredients),steps:main?[chickenStep,method]:[method]}
 }
 const items=r.items.map(([k,q])=>{
  if(k==='chicken')return [k,150]
  if(k==='spinach'&&coldSpinach.has(r.id)||k==='pepper'&&freshPepper.has(r.id))return [k,q]
  // Udon is sold cooked. Weigh the replacement noodles dry.
  if(k==='udon')q=Math.round(q*0.42/5)*5
  if(k==='sesame')q=Math.min(q,7)
  if(k==='cheddar')q=Math.min(q,20)
  if(k==='mozzarella')q=Math.min(q,60)
  return [substitutions[k]||k,q]
 })
 if(items.every(([k,q],i)=>r.items[i][0]===k&&r.items[i][1]===q))return
 const has=key=>items.some(([k])=>k===key)
 const prep=[]
 if(has('mie'))prep.push('Boil the dry mie noodles according to the packet. Drain and set aside.')
 if(has('frozen-spinach'))prep.push('Cook the frozen spinach according to the packet and drain well before adding it.')
 if(has('frozen-pepper'))prep.push('Cook the frozen diced peppers according to the packet and drain before adding them.')
 const steps=r.steps.map(s=>s.replace(/ready-to-heat udon|udon/gi,'cooked noodles')
  .replace(/Prepare cooked noodles and (peas|edamame) according to their packages\./,'Prepare $1 according to the packet.')
  .replace('Prepare cooked noodles according to the package. ','')
  .replace('Loosen the cooked noodles with a splash of water and heat according to the packet.','Toss in the cooked noodles with a splash of water.')
  .replaceAll('passata','chopped tomatoes and their juices')
  .replace(/sliced pepper/g,'diced pepper').replace(/wilt (?:in |the )?spinach/gi,'fold in the spinach').replace('until wilted','until hot').replace('hot and wilted','hot'))
 return {...common,title:r.title.replace('Udon','Mie'),items,steps:[...prep,...steps],minutes:r.minutes+(prep.length?5:0)}
}
export function withValues(list){
 return [...list,...list.map(version).filter(Boolean)]
}
export function recipeBook(recipes,value=false){
 const out={}
 for(const r of Object.values(recipes)){
  if(r.original&&r.id==='value-'+r.original&&recipes[r.original])continue
  const alt=recipes['value-'+r.id]
  const pick=value&&alt?.original===r.id?alt:r
  out[pick.id]=pick
 }
 return out
}
