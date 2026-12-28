import stores from './catalog/stores.json' with {type:'json'}
import {itemPath} from './ah.js'
export {stores}

const fields=['kcal','protein','carbs','fat','fiber','sugar','saturated','salt']
const fold=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').trim()
export const storeLabel=id=>Object.hasOwn(stores,id)?stores[id].name+' · '+id.slice(0,2).toUpperCase():''
export function storeFile(id){
 if(!Object.hasOwn(stores,id))throw Error('Unknown retailer')
 return '/catalog/'+id+'-'+stores[id].hash+'.json'
}
export function listingUrl(id,ref){
 if(!ref||!Object.hasOwn(stores,id))return ''
 const base=stores[id].base
 if(!base||!/^[-a-zA-Z0-9_%./~µ=,'!()]+$/.test(ref)||ref.includes('..')||ref.startsWith('/'))return ''
 if(id==='nl-ah'&&!itemPath(base+ref)){
  const sku=ref.split('/')[0]
  return /^wi\d+$/.test(sku)?base+sku:''
 }
 return base+ref
}
export function productLink(p){
 if(p.retailer&&p.listing)return listingUrl(p.retailer,p.listing)
 if(p.barcode&&/^(?:\d{8}|\d{12,14})$/.test(p.barcode))return 'https://world.openfoodfacts.org/product/'+p.barcode
 return ''
}
export function unpack(id,row){
 const [name,quantity,price,observed,barcode,listing,values,label,discount]=row
 const url=id==='nl-ah'?listingUrl(id,listing):''
 const n={}
 fields.forEach((key,i)=>{if(values[i]!=null)n[key]=values[i]})
 return {name,unit:quantity<0?'ml':'g',size:quantity?Math.abs(quantity):null,price,observed,barcode,listing,n,
  label,discount:!!discount,retailer:id,url:itemPath(url)?url:'',source:listing?'Checkjebon':price==null?'Open Food Facts':'Open Prices'}
}
export function storeSearch(rows,query='',coverage='all',order='default'){
 const words=fold(query).split(/\s+/).filter(Boolean)
 const hits=[]
 for(let i=0;i<rows.length;i++){
  const [name,quantity,price,,code,ref,values]=rows[i]
  if(coverage!=='all'&&price==null)continue
  if(coverage==='complete'&&(!quantity||values.length<4||!values.slice(0,4).every(Number.isFinite)))continue
  if(words.length){
   const text=fold(name)+' '+code+' '+ref
   if(!words.every(w=>text.includes(w)))continue
  }
  hits.push(i)
 }
 const value=([,qty,price])=>price==null?Infinity:order==='price'?price:qty?price/Math.abs(qty):Infinity
 if(order==='price'||order==='unit')hits.sort((a,b)=>value(rows[a])-value(rows[b]))
 return hits
}
export function sameListing(p,q){
 if(p.url&&q.url&&itemPath(p.url)&&itemPath(p.url)?.split('/')[3]===itemPath(q.url)?.split('/')[3])return true
 return !!p.retailer&&p.retailer===q.retailer&&!!((p.barcode&&p.barcode===q.barcode)||(p.listing&&p.listing===q.listing))
}
