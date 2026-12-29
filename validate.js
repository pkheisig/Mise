import {stores,productLink} from './markets.js'
function validListing(v){
 if(v.retailer===undefined)return true
 return typeof v.retailer==='string'&&Object.hasOwn(stores,v.retailer)&&
  (!v.observed||str(v.observed,10)&&validDate(v.observed))&&
  (!v.barcode||str(v.barcode,14)&&/^(?:\d{8}|\d{12,14})$/.test(v.barcode))&&
  (!v.listing||str(v.listing,256))&&!!productLink(v)&&
  (!v.url||(v.retailer==='nl-ah'&&v.url===productLink(v)))
}
// Only accept records the client can interpret, including when a device follows a pairing link.
const idOK=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,62}$/.test(v)&&v!=='constructor'
const str=(v,max=512)=>typeof v==='string'&&v.length<=max
const positive=v=>Number.isFinite(v)&&v>0&&v<=1e7
const nonnegative=v=>v===0||positive(v)
const numbers=n=>n&&typeof n==='object'&&!Array.isArray(n)&&Object.entries(n).every(([k,v])=>/^[a-zA-Z0-9-]{1,63}$/.test(k)&&nonnegative(v))
const validDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)
function validChicken(v){
 const c=v.chicken
 if(c===undefined)return true
 return !!c&&['pot','air'].includes(c.method)&&typeof c.done==='boolean'&&
  (c.cooked===null||c.done&&Number.isSafeInteger(c.cooked)&&positive(c.cooked))&&
  Array.isArray(c.ids)&&c.ids.length>0&&new Set(c.ids).size===c.ids.length&&
  c.ids.every(id=>idOK(id)&&v.batches.some(b=>b?.[0]===id)&&Array.isArray(v.recipes?.[id]?.items)&&v.recipes[id].items.some(x=>x?.[0]==='chicken'))
}
export function validRecord({id,value:v}){
 const [type,key]=id.split(':')
 switch(type){
 case 'menu':return idOK(key)&&(v===null||!!(v&&str(v.name,60)&&v.name.trim()&&Array.isArray(v.days)&&v.days.length===7&&v.days.some(d=>d?.length)&&v.days.every(d=>Array.isArray(d)&&d.length<500&&d.every(x=>x&&idOK(x.id)&&positive(x.qty)))))
 case 'cart':return validDate(key)&&numbers(v)&&Object.entries(v).every(([k,n])=>idOK(k)&&Number.isInteger(n)&&n<=99)
 case 'staples':return key==='always'&&v&&typeof v==='object'&&!Array.isArray(v)&&Object.entries(v).every(([id,x])=>idOK(id)&&typeof x==='boolean')
 case 'rating':return idOK(key)&&Number.isInteger(v)&&v>=0&&v<=5
 case 'prefs':if(key==='display')return v&&['Grid','List'].includes(v.layout)&&str(v.order,100)&&typeof v.discounts==='boolean'
 return key==='generator'&&v&&(v.batchChicken===undefined||typeof v.batchChicken==='boolean')&&(v.useValue===undefined||typeof v.useValue==='boolean')&&(v.usePacks===undefined||typeof v.usePacks==='boolean')&&[v.kcal,v.protein,v.minRating].every(n=>n===undefined||nonnegative(n))&&positive(v.budget)&&positive(v.maxMinutes)&&[v.preferred,v.excluded].every(a=>Array.isArray(a)&&a.every(idOK))
 case 'pantry':return validDate(key)&&numbers(v)
 case 'feed':return key==='ah'&&v&&Array.isArray(v.cart)&&v.cart.length<1000&&v.cart.every(x=>x&&/^wi[0-9]+$/.test(x.sku)&&str(x.name)&&str(x.url,2048)&&(!x.image||str(x.image,2048))&&positive(x.quantity)&&(x.price==null||nonnegative(x.price)))&&numbers(v.prices)&&(!v.cartDate||validDate(v.cartDate))&&(!v.cartWeek||validDate(v.cartWeek))
 case 'cook':return validDate(key)&&(v===null||!!(v&&Array.isArray(v.batches)&&v.progress&&validChicken(v)&&v.batches.every(b=>{
   if(!Array.isArray(b))return false
   const r=v.recipes?.[b[0]],p=v.progress[b[0]]
   return idOK(b[0])&&positive(b[1])&&r&&str(r.title)&&str(r.keep,1000)&&Array.isArray(r.items)&&r.items.every(x=>Array.isArray(x)&&idOK(x[0])&&positive(x[1]))&&Array.isArray(r.steps)&&r.steps.every(x=>str(x,16000))&&(!p||(Number.isInteger(p.step)&&p.step>=0&&Number.isFinite(p.end)))
 })))
 case 'start':return key==='week'&&str(v,10)&&validDate(v)
 case 'step':case 'heart':return typeof v==='boolean'
 case 'stock':case 'bought':return nonnegative(v)
 case 'log':return validDate(key)&&Array.isArray(v)&&v.length<500&&v.every(x=>x&&(x.recipeId===undefined||idOK(x.recipeId))&&str(x.title)&&positive(x.qty)&&['g','ml','portions'].includes(x.unit)&&numbers(x.n)&&numbers(x.partial)&&Number.isSafeInteger(x.count)&&x.count<1000&&x.count>=0&&nonnegative(x.cost))
 case 'plan':return validDate(key)&&Array.isArray(v)&&v.length<500&&v.every(x=>x&&idOK(x.id)&&positive(x.qty))
 case 'recipe':return v&&v.id===key&&idOK(key)&&str(v.title)&&['Breakfast','Lunch','Dinner','Snack'].includes(v.slot)&&positive(v.minutes)&&str(v.keep,1000)&&Array.isArray(v.steps)&&v.steps.every(x=>str(x,16000))&&Array.isArray(v.items)&&v.items.length>0&&v.items.length<1000&&v.items.every(x=>Array.isArray(x)&&idOK(x[0])&&positive(x[1]))&&(!v.image||(str(v.image,580000)&&(/^[a-z0-9-]+\.jpg$/.test(v.image)||v.image.startsWith('data:image/jpeg;base64,'))))
 case 'product':return v&&validListing(v)&&v.id===key&&idOK(key)&&str(v.name)&&str(v.url,2000)&&(!v.image||str(v.image,2000))&&['ml','g'].includes(v.unit)&&nonnegative(v.price)&&positive(v.size)&&numbers(v.n)&&(!v.generic||idOK(v.generic))
 default:return false
 }
}
