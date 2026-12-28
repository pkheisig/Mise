import {englishLabel} from './product-names.js'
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
export function frontPhoto(code,rev){
 if(!/^(?:\d{8}|\d{12,14})$/.test(code)||!/^([a-z]{2})\.\d+$/.test(rev))return ''
 const path=code.length>8?code.replace(/^(\d{3})(\d{3})(\d{3})/,'$1/$2/$3/'):code
 return 'https://images.openfoodfacts.org/images/products/'+path+'/front_'+rev+'.200.jpg'
}
export function unpack(id,row){
 const [name,quantity,price,observed,barcode,listing,values,label,discount,photo,english]=row
 const url=id==='nl-ah'?listingUrl(id,listing):''
 const n={}
 fields.forEach((key,i)=>{if(values[i]!=null)n[key]=values[i]})
 return {name,...(english?{english}:{}),...(photo?{image:frontPhoto(barcode,photo)}:{}),unit:quantity<0?'ml':'g',size:quantity?Math.abs(quantity):null,price,observed,barcode,listing,n,
  label,discount:!!discount,retailer:id,url:itemPath(url)?url:'',source:listing?'Checkjebon':price==null?'Open Food Facts':'Open Prices'}
}
const searches=new WeakMap()
export function storeSearch(rows,query='',coverage='all',order='default',photos=new Map()){
 let index=searches.get(rows)
 if(!index){index=[];searches.set(rows,index)}
 const saved=row=>photos.size&&row[5]?photos.get(row[5].split('/')[0]):''
 const hasPhoto=row=>row[9]||saved(row)
 const words=fold(query).split(/\s+/).filter(Boolean)
 const hits=[]
 for(let i=0;i<rows.length;i++){
  const [name,quantity,price,,code,ref,values]=rows[i]
  if(coverage==='photo'&&!hasPhoto(rows[i]))continue
  if((coverage==='priced'||coverage==='complete')&&price==null)continue
  if(coverage==='complete'&&(!quantity||values.length<4||!values.slice(0,4).every(Number.isFinite)))continue
  if(words.length){
   const text=index[i]??=fold(name+' '+englishLabel(name)+' '+(rows[i][10]||''))+' '+code+' '+ref
   if(!words.every(w=>text.includes(w)||fold(saved(rows[i])||'').includes(w)))continue
  }
  hits.push(i)
 }
 const value=([,qty,price])=>price==null?Infinity:order==='price'?price:qty?price/Math.abs(qty):Infinity
 if(order==='price'||order==='unit')hits.sort((a,b)=>value(rows[a])-value(rows[b]))
 if(order==='default')return [...hits.filter(i=>rows[i][2]!=null&&hasPhoto(rows[i])),...hits.filter(i=>rows[i][2]!=null&&!hasPhoto(rows[i])),...hits.filter(i=>rows[i][2]==null)]
 return hits
}
export function sameListing(p,q){
 if(p.url&&q.url&&itemPath(p.url)&&itemPath(p.url)?.split('/')[3]===itemPath(q.url)?.split('/')[3])return true
 return !!p.retailer&&p.retailer===q.retailer&&!!((p.barcode&&p.barcode===q.barcode)||(p.listing&&p.listing===q.listing))
}
