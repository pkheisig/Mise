import {itemPath} from './ah.js'
export const sku=p=>itemPath(p.url)?.split('/')[3]
export function basketLines({lines,products,cart=[],overrides={},always={},checked=()=>false}){
 const seen=new Set(),out=[]
 const add=(p,packs,needed=0)=>{
  const id=p.id
  if(seen.has(id))return
  seen.add(id)
  const target=overrides[id]??(always[id]||checked({p,packs})?0:packs)
  const code=sku(p)
  const current=code?cart.find(x=>x.sku===code)?.quantity||0:0
  const delta=Math.max(0,target-current)
  out.push({id,name:p.name,sku:code,url:p.url,size:p.size,unit:p.unit,price:p.price,packs,needed,target,current,delta,extra:delta*p.price})
 }
 for(const l of lines)add(l.p,l.packs,l.q)
 for(const id of Object.keys(overrides))if(products[id]?.id===id&&!seen.has(id))add(products[id],0)
 return out
}
export function cartDraft(items){
 return items.filter(x=>x.sku&&x.target>0&&x.delta>0).map(({sku,url,target,current})=>({sku,url,target,current}))
}
