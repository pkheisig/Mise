// Independent of the release cache. A new rendition or revision gets its own URL.
const pending=new Map()
async function load(url){
 const cache=await caches.open('ah-product-photos-v1').catch(()=>null)
 const hit=await cache?.match(url).catch(()=>null)
 const response=hit||await fetch(url,{credentials:'omit',cache:'force-cache',referrerPolicy:'no-referrer'})
 if(!response.ok||!response.headers.get('Content-Type')?.startsWith('image/'))throw Error()
 const blob=await response.blob()
 const preview=new Image()
 preview.src=URL.createObjectURL(blob)
 try{await preview.decode()}
 catch(e){if(hit)await cache.delete(url);throw e}
 finally{URL.revokeObjectURL(preview.src)}
 if(!hit&&cache)await cache.put(url,new Response(blob)).catch(()=>{})
 return blob
}
const observer=new IntersectionObserver(entries=>{
 for(const {target,isIntersecting} of entries)if(isIntersecting){
  observer.unobserve(target)
  target.show()
 }
},{rootMargin:'500px'})
class PackPhoto extends HTMLElement{
 connectedCallback(){if(this.dataset.src)observer.observe(this)}
 disconnectedCallback(){
  observer.unobserve(this)
  if(this.src)URL.revokeObjectURL(this.src)
 }
 async show(){
  const url=this.dataset.src
  if(!url.startsWith('https://static.ah.nl/')&&!url.startsWith('https://images.openfoodfacts.org/images/products/'))return
  if(!pending.has(url))pending.set(url,load(url).finally(()=>pending.delete(url)))
  const img=new Image()
  img.alt=''
  try{
   const blob=await pending.get(url)
   if(!this.isConnected)return
   img.src=this.src=URL.createObjectURL(blob)
  }catch{img.src=url;img.referrerPolicy='no-referrer'}
  try{await img.decode();if(this.isConnected)this.replaceChildren(img)}catch{}
 }
}
customElements.define('mise-pack',PackPhoto)
