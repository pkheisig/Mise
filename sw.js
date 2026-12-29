const assetSet=new Set(assets)
const alwaysFresh=new Set(['/','/manifest.webmanifest','/theme.js'])
const isCore=p=>alwaysFresh.has(p)||/^\/[^/]+\.(?:js|css)$/.test(p)||p==='/dm.woff2'
let cachePromise
const openCache=()=>cachePromise??=caches.open(version)

async function fetchPool(paths,cache,concurrency=6){
  let i=0
  const workers=Array.from({length:Math.min(concurrency,paths.length)},async()=>{
    while(i<paths.length){
      const path=paths[i++]
      try{
        const res=await fetch(path,alwaysFresh.has(path)?{cache:'no-store'}:undefined)
        if(!res.ok)throw new Error('Asset fetch failed: '+path+' ('+res.status+')')
        await cache.put(path,res)
      }catch(error){
        // A missing thumbnail must not strand the entire app on the old catalog.
        if(isCore(path))throw error
      }
    }
  })
  await Promise.all(workers)
}

self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await openCache()
  const existingNames=(await caches.keys()).filter(name=>name.startsWith('mise-')&&name!==version)
  const prevCaches=await Promise.all(existingNames.map(name=>caches.open(name)))
  const coreMissing=[]
  const mediaMissing=[]
  await Promise.all(assets.map(async path=>{
    if(!alwaysFresh.has(path)){
      if(await cache.match(path))return
      for(const prev of prevCaches){
        const hit=await prev.match(path)
        if(hit&&hit.ok){
          await cache.put(path,hit)
          return
        }
      }
    }
    if(path.startsWith('/scanner-'))return
    if(isCore(path))coreMissing.push(path)
    else mediaMissing.push(path)
  }))
  if(coreMissing.length)await fetchPool(coreMissing,cache,6)
  if(mediaMissing.length)await fetchPool(mediaMissing,cache,6)
  await self.skipWaiting()
})()))

self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()){
    if(name.startsWith('mise-')&&name!==version)await caches.delete(name)
  }
  await self.clients.claim()
})()))

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return
  const u=new URL(event.request.url)
  if(u.origin!==self.location.origin||u.pathname.startsWith('/api/'))return
  if(u.pathname==='/open'&&event.request.mode==='navigate'){
    event.respondWith((async()=>{
      try{
        const res=await fetch(event.request,{cache:'no-store'})
        if(res.ok)return res
      }catch{}
      return (await (await openCache()).match('/'))||Response.error()
    })())
    return
  }
  const path=u.pathname==='/index.html'&&event.request.mode==='navigate'?'/':u.pathname
  if(!assetSet.has(path))return
  event.respondWith((async()=>{
    const cache=await openCache()
    const cached=await cache.match(path)
    if(cached)return cached
    const res=await fetch(event.request)
    if(res&&res.ok&&res.type==='basic')cache.put(path,res.clone()).catch(()=>{})
    return res
  })())
})
