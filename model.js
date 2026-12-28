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
