export const macros={kcal:['Energy','kcal'],protein:['Protein','g'],carbs:['Carbohydrates','g'],fat:['Fat','g'],fiber:['Fibre','g'],sugar:['Sugars','g'],saturated:['Saturated fat','g'],salt:['Salt','g']}
export const slots=['Breakfast','Lunch','Dinner','Snack']
export function dateAt(start,days=0){
  let d=start?new Date(start+'T12:00:00'):new Date()
  d.setDate(d.getDate()+days)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export const monday=day=>dateAt(day,-((new Date(day+'T12:00:00').getDay()+6)%7))
export const week=day=>Array.from({length:7},(_,i)=>dateAt(monday(day),i))
export const starter=i=>['breakfast',i<4?'honey':'udon',i<4?'shawarma':'texmex','yogurt'].map(id=>({id,qty:1}))
export function sumItems(items){
  const map=new Map()
  for(let [id,v] of items) map.set(id,(map.get(id)||0)+v)
  return [...map].map(([id,q])=>[id,Math.round(q*1e6)/1e6])
}
export function combine(meals,recipes){
  return sumItems(meals.flatMap(({id,qty})=>recipes[id].items.map(([i,v])=>[i,v*qty])))
}
export function totals(items,products,micros,stock={}){
  const n={},missing={},lines=[]
  let cost=0,checkout=0
  for(const [id,q] of sumItems(items)){
    const p=products[id],have=stock[id]||0
    const packs=Math.ceil(Math.max(0,q-have)/p.size-1e-10)||0
    const used=q*p.price/p.size
    cost+=used
    checkout+=packs*p.price
    lines.push({p,q,packs,have,used,left:Math.round((have+packs*p.size-q)*1e6)/1e6})
    const micro=micros.foods[p.generic??id]?.n||{}
    for(const k of new Set([...Object.keys(macros),...Object.keys(micros.fields)])){
      const value=p.n[k]??micro[k]
      if(Number.isFinite(value)) n[k]=(n[k]||0)+value*q/100
      else (missing[k]??=[]).push(p.name)
    }
  }
  return {n,missing,cost,checkout:Math.round(checkout*100)/100,lines}
}
export const budget=i=>['cottage-toast',i<4?'balsamic-caprese':'tomato-mozzarella',i<4?'pesto-pasta':'mushroom-pasta','banana-oats'].map(id=>({id,qty:1}))

export function cheapest(options,required){
 if(!options.length||required<=0||options.some(p=>!Number.isInteger(p.size))||required>50000)return null
 const memo=[{cost:0,picks:new Map()}]
 for(let n=1;n<=Math.ceil(required);n++){
  let best
  for(const p of options){
   const prev=memo[Math.max(0,n-p.size)],cost=prev.cost+Math.round(p.price*100)
   if(!best||cost<best.cost){
    const picks=new Map(prev.picks);picks.set(p,(picks.get(p)||0)+1)
    best={cost,picks}
   }
  }
  memo.push(best)
 }
 const {cost,picks}=memo.at(-1)
 return {cost:cost/100,picks:[...picks]}
}

// Consume each logged portion only once, including split meals and repeated plan rows.
// Older snapshots have a title but no recipe ID. Only infer unambiguous matches.
export function remainingMeals(plan,log,recipes){
 const titles=new Map(),credit=new Map()
 for(const {id} of plan){
  const title=recipes[id].title
  if(!titles.has(title))titles.set(title,id)
  else if(titles.get(title)!==id)titles.set(title,null)
 }
 for(const x of log){
  if(x.unit!=='portions')continue
  const id=x.recipeId??titles.get(x.title)
  if(id)credit.set(id,(credit.get(id)||0)+x.qty)
 }
 const remaining=[]
 for(const {id,qty} of plan){
  const logged=credit.get(id)||0
  credit.set(id,Math.max(0,logged-qty))
  const left=Math.round((qty-logged)*1e6)/1e6
  if(left>0)remaining.push({id,qty:left})
 }
 return remaining
}

// Related foods share ingredient preferences, but frozen and dry products
// must not be offered as direct gram-for-gram swaps at checkout.
export const ingredientFamily=id=>({'frozen-spinach':'spinach','frozen-pepper':'pepper','tinned-tomato':'tomato'})[id]||id
export const vegetables=new Set('frozen-spinach frozen-pepper tinned-tomato broccoli pepper edamame spring zucchini onion cucumber tomato spinach wok beans corn carrot peas mushroom chickpeas passata lentils avocado'.split(' '))

// The limiting ingredient determines how many portions fit after other meals.
// Existing AH packs, bought packs and desired totals may describe the same packs.
export function batchCapacity(items,cart,stock,portions,bought=()=>0){
 const byId=new Map(cart.map(l=>[l.id,l]))
 let capacity=Infinity
 for(const [id,q] of sumItems(items)){
  const line=byId.get(id)
  if(!line)return 0
  const packs=line.coveredPacks??Math.max(line.target,line.current,bought(id))
  const otherMeals=line.needed-q*portions
  const available=(stock[id]||0)+packs*line.size-otherMeals
  capacity=Math.min(capacity,Math.floor(available/q+1e-8))
 }
 return Number.isFinite(capacity)?Math.max(0,capacity):0
}
