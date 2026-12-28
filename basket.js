import {itemPath} from './ah.js'
export const sku=p=>itemPath(p.url)?.split('/')[3]
export function basketLines({lines,products,cart=[],overrides={},always={},bought=()=>0}){
 const seen=new Set(),out=[]
 const add=(p,packs,needed=0)=>{
  const id=p.id
  if(seen.has(id))return
  seen.add(id)
  const code=sku(p)
  const current=code?cart.find(x=>x.sku===code)?.quantity||0:0
  // The same pack can be checked off and present in the retailer's cart.
  // Transfer only the outstanding quantity, keeping the real AH count intact.
  const paid=bought(id),held=Math.max(paid,current)
  const target=overrides[id]??(always[id]||paid>=packs?0:packs-(held-current))
  const delta=Math.max(0,target-current)
  const coveredPacks=overrides[id]===undefined?held+delta:Math.max(held,target)
  out.push({id,name:p.name,sku:code,url:p.url,size:p.size,unit:p.unit,price:p.price,packs,needed,target,current,delta,coveredPacks,extra:delta*p.price})
 }
 for(const l of lines)add(l.p,l.packs,l.q)
 for(const id of Object.keys(overrides))if(products[id]?.id===id&&!seen.has(id))add(products[id],0)
 return out
}
export function cartDraft(items){
 return items.filter(x=>x.sku&&x.target>0&&x.delta>0).map(({sku,url,target,current})=>({sku,url,target,current}))
}

export function basketEstimate(lines){
 let packs=0,cents=0,manual=0
 for(const x of lines){
  packs+=x.delta
  const price=Math.round(x.extra*100)
  cents+=price
  if(!x.sku)manual+=price
 }
 return {packs,total:cents/100,manual:manual/100,transfer:(cents-manual)/100}
}
