import {productName} from './product-names.js'
import {stores,storeFile,storeSearch,unpack,sameListing} from './markets.js'

export function marketBrowser({esc,btn,link,opt,money,num,search,thumb,sourceLink,check}){
 let id='',rows,controller,failed=false,coverage='all',order='default',limit=30
 const loaded=new Map()
 const picker=()=>`<select id="retailer" aria-label="Retailer">${opt('','My products',id)}${[['nl','Netherlands'],['de','Germany']].map(([country,label])=>
  `<optgroup label="${label}">${Object.keys(stores).filter(k=>k.startsWith(country+'-')).sort((a,b)=>stores[a].name.localeCompare(stores[b].name)).map(k=>opt(k,stores[k].name+' · '+country.toUpperCase()+' ('+num(stores[k].count)+')',id)).join('')}</optgroup>`).join('')}</select>`
 function controls(q,local){
  return `<div class="tools marketTools">${picker()}${search('search',id?'Name, brand or barcode':'Product or AH link',q)}
  ${id?`<select id="marketOrder" aria-label="Sort products">${opt('default','Priced first',order)}${opt('price','Pack price',order)}${opt('unit','Unit price',order)}</select>
  <select id="coverage" aria-label="Product details">${opt('all','All packs',coverage)}${opt('priced','With price',coverage)}${opt('complete','Complete packs',coverage)}${opt('photo','With photo',coverage)}</select>`:local}</div>`
 }
 async function load(key,render){
  controller?.abort()
  id=key;limit=30;rows=null;failed=false
  render()
  if(!id)return
  if(loaded.has(key)){
   rows=loaded.get(key)
   loaded.delete(key);loaded.set(key,rows)
   render(true);return
  }
  controller=new AbortController()
  const {signal}=controller
  try{
   const res=await fetch(storeFile(key),{signal})
   if(!res.ok)throw Error()
   const data=await res.json()
   if(!signal.aborted){
    rows=data
    loaded.set(key,rows)
    if(loaded.size>3)loaded.delete(loaded.keys().next().value)
   }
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
  const photos=new Map()
  if(id==='nl-ah')for(const p of Object.values(products)){
   const code=p.url?.split('/')[5]
   if(code&&p.image)photos.set(code,productName(p))
  }
  const hits=storeSearch(rows,q,coverage,order,photos)
  const list=hits.slice(0,limit).map(i=>{
   const p=unpack(id,rows[i]),match=find(i,products),saved=!!match.id
   const size=p.size?num(p.size,2)+' '+p.unit:p.label
   const unit=p.size&&p.price!=null?money(p.price*1000/p.size)+'/'+(p.unit==='g'?'kg':'l'):''
   const display=productName(saved?match:p)
   const hasSize=size&&display.toLowerCase().replaceAll(' ','').endsWith(size.toLowerCase().replaceAll(' ',''))
   const meta=[hasSize?'':size,p.observed,p.discount?'Offer':''].filter(Boolean).join(' · ')
   return `<div class="row prod shelfItem">
    <button class="grow name" data-do="listing ${i}">${thumb(match.image?match:p)}<span>${esc(display)}${saved?check:''}<small>${esc(meta)}</small></span></button>
    <div class="shelfPrice"><strong>${p.price==null?'—':money(p.price)}</strong><small>${unit}</small></div>${sourceLink(p,true)}</div>`
  }).join('')
  return `<div class="spread marketCount"><span role="status">${num(hits.length)} ${hits.length===1?'product':'products'}</span>
   ${link('/catalog/sources.txt','Sources')}</div>
   <div class="products shelf">${list||'<p>No matching products</p>'}</div>${hits.length>limit?btn('marketMore','Show more','soft full'):''}`
 }
 return {get id(){return id},controls,load,find,results,
  more(){limit+=30},reset(){limit=30},
  sort(value){order=value;limit=30},filter(value){coverage=value;limit=30}}
}
