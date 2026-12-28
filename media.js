const json=(obj,status=200)=>Response.json(obj,{status,headers:{'Cache-Control':'no-store'}})
export function normalizeFood(p){
 const n={},values=p.nutriments||{}
 for(const [key,field] of Object.entries({kcal:'energy-kcal',protein:'proteins',carbs:'carbohydrates',fiber:'fiber',fat:'fat',salt:'salt',sugar:'sugars',saturated:'saturated-fat'})){
  const value=values[field+'_100g']
  if(Number.isFinite(value)&&value>=0)n[key]=value
 }
 const pack=String(p.quantity||'').replace(',','.').match(/^\s*(\d+(?:\.\d+)?)\s*(kg|g|l|ml)\s*$/i)
 const u=pack?.[2].toLowerCase()
 return {name:p.product_name_nl||p.product_name||'',n,size:pack?+pack[1]*(['kg','l'].includes(u)?1000:1):null,unit:u?.includes('l')?'ml':'g'}
}
export async function media(req,env){
 const u=new URL(req.url)
 if(u.pathname==='/api/barcode'&&req.method==='GET'){
  const code=u.searchParams.get('code')
  if(!/^(?:\d{8}|\d{12,14})$/.test(code))return json({},400)
  try{
   const r=await fetch('https://world.openfoodfacts.org/api/v2/product/'+code+'.json?fields=product_name_nl,product_name,quantity,nutriments',{headers:{'User-Agent':'Mise/1.1 (https://mise-kitchen.pkheisig.workers.dev)'},cf:{cacheTtl:86400,cacheEverything:true},signal:AbortSignal.timeout(7000)})
   if(!r.ok)return json({},r.status)
   const {product}=await r.json()
   return product?json(normalizeFood(product)):json({},404)
  }catch{return json({},502)}
 }
 return json({},405)
}
