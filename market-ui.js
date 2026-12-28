import {stores,storeFile,storeSearch,unpack,sameListing} from './markets.js'

export function marketBrowser({esc,btn,link,opt,money,num,search,plus,check}){
 let id='',rows,controller,failed=false,coverage='all',order='default',limit=30
 const picker=()=>`<select id="retailer" aria-label="Retailer">${opt('','My products',id)}${[['nl','Netherlands'],['de','Germany']].map(([country,label])=>
  `<optgroup label="${label}">${Object.keys(stores).filter(k=>k.startsWith(country+'-')).sort((a,b)=>stores[a].name.localeCompare(stores[b].name)).map(k=>opt(k,stores[k].name+' · '+country.toUpperCase()+' ('+num(stores[k].count)+')',id)).join('')}</optgroup>`).join('')}</select>`
 function controls(q,local){
  return `<div class="tools marketTools">${picker()}${search('search',id?'Name, brand or barcode':'Product or AH link',q)}
  ${id?`<select id="marketOrder" aria-label="Sort products">${opt('default','Priced first',order)}${opt('price','Pack price',order)}${opt('unit','Unit price',order)}</select>
  <select id="coverage" aria-label="Product details">${opt('all','All packs',coverage)}${opt('priced','With price',coverage)}${opt('complete','Complete packs',coverage)}</select>`:local}</div>`
 }
 async function load(key,render){
  controller?.abort()
  id=key;limit=30;rows=null;failed=false
  render()
  if(!id)return
  controller=new AbortController()
  const {signal}=controller
  try{
   const res=await fetch(storeFile(key),{signal})
   if(!res.ok)throw Error()
   const data=await res.json()
   if(!signal.aborted)rows=data
  }catch{if(!signal.aborted)failed=true}
  if(!signal.aborted)render(true)
 }
 function find(i,products){
  const p=unpack(id,rows[i])
  return Object.values(products).find(other=>sameListing(p,other))||p
 }
 function results(q,products){
  if(failed)return btn('retryStore','Retry','soft')
  if(!rows)return '<p role="status">Loading…</p>'
  const hits=storeSearch(rows,q,coverage,order)
  const list=hits.slice(0,limit).map(i=>{
   const p=unpack(id,rows[i]),saved=!!find(i,products).id
   const size=p.size?num(p.size,2)+' '+p.unit:p.label
   const unit=p.size&&p.price!=null?money(p.price*1000/p.size)+'/'+(p.unit==='g'?'kg':'l'):''
   const hasSize=size&&p.name.toLowerCase().replaceAll(' ','').endsWith(size.toLowerCase().replaceAll(' ',''))
   const meta=[hasSize?'':size,p.observed,p.discount?'Offer':''].filter(Boolean).join(' · ')
   return `<button type="button" class="row shelfItem" data-do="listing ${i}"><span class="grow">${esc(p.name.replace(/^AH\s+/,''))}<small>${esc(meta)}</small></span><span class="shelfPrice">${p.price==null?'—':money(p.price)}<small>${unit}</small></span><span class="shelfIcon">${saved?check:plus}</span></button>`
  }).join('')
  return `<div class="spread marketCount"><span role="status">${num(hits.length)} ${hits.length===1?'product':'products'}</span>
   ${link('/catalog/sources.txt','Sources')}</div>
   <div class="products shelf">${list}</div>${hits.length>limit?btn('marketMore','Show more','soft full'):''}`
 }
 return {get id(){return id},controls,load,find,results,
  more(){limit+=30},reset(){limit=30},
  sort(value){order=value;limit=30},filter(value){coverage=value;limit=30}}
}
