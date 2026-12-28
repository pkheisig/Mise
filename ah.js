const origin='https://www.ah.nl'
export function itemPath(q){
  try{
    const u=new URL(q,origin)
    if(u.origin===origin&&/^\/producten\/product\/wi\d+(?:\/[a-z\d-]+)?\/?$/i.test(u.pathname))return u.pathname
  }catch{}
}
export function nutrients(rows){
  const n={}
  for(let row of rows){
    const str=row.join(' ').toLowerCase().replace(/(\d),(\d)/g,'$1.$2')
    const key=[['energie','kcal'],['onverzadigd',null],['verzadigd','saturated'],['suiker','sugar'],['vet','fat'],['koolhyd','carbs'],['eiwit','protein'],['vezel','fiber'],['zout','salt']].find(([needle])=>str.includes(needle))?.[1]
    const val=str.match(key==='kcal'?/([\d.]+)\s*kcal/:/([\d.]+)\s*g\b/)
    if(key&&val&&!str.includes('<'))n[key]=Number(val[1])
  }
  return n
}
export async function readAH(q){
  const path=itemPath(q)
  if(!path&&(!q.trim()||q.length>75||q.includes('://')))throw Error()
  const url=origin+(path||'/zoeken?query='+encodeURIComponent(q))
  const res=await fetch(url,{headers:{Accept:'text/html','Accept-Language':'nl-NL'},redirect:'error',signal:AbortSignal.timeout(8500)})
  if(!res.ok)throw Error()
  const hits=new Map(),ld=[],rows=[]
  const parser=new HTMLRewriter()
  .on('a[href*="/producten/product/"]',{element(el){
    const p=itemPath(el.getAttribute('href'))
    const label=el.getAttribute('aria-label')
    if(p&&label&&hits.size<30)hits.set(p,{url:origin+p,name:label})
  }})
  .on('script[type="application/ld+json"]',{element(){ld.push('')},text(t){ld[ld.length-1]+=t.text}})
  .on('table tr',{element(){rows.push([])}})
  .on('table tr td, table tr th',{element(){rows.at(-1)?.push('')},text(t){let row=rows.at(-1);if(row)row[row.length-1]+=t.text}})
  await parser.transform(res).arrayBuffer()
  if(!path){if(!hits.size)throw Error();return {hits:[...hits.values()]}}
  const p=ld.flatMap(s=>{try{const x=JSON.parse(s);return x['@graph']||x}catch{return []}}).find(x=>x['@type']==='Product')
  if(!p?.name)throw Error()
  const w=String(p.weight?.value||p.weight||'')+' '+(p.weight?.unitText||p.weight?.unitCode||'')
  const m=w.replace(',','.').match(/([\d.]+)\s*(kg|kilogram|g|ml|milliliter|l)\b/i)
  const unit=m&&/l/i.test(m[2])&&!/gram/i.test(m[2])?'ml':'g'
  const size=m?Number(m[1])*(/^(kg|kilogram|l)$/i.test(m[2])?1000:1):null
  const image=Array.isArray(p.image)?p.image[0]:p.image
  return {url,name:p.name,price:Number((p.offers?.[0]||p.offers)?.price)||null,unit,size,n:nutrients(rows),image:typeof image==='string'?image:image?.url}
}
