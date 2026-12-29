import {openDB} from 'idb'
import {createSyncClient,blankState,packRecord,unpackRecords} from './sync-core.js'

const joined=location.hash.match(/^#join=([a-f0-9]{64})$/)?.[1]
if(location.hash||location.pathname==='/open')history.replaceState(null,'','/')
const current=localStorage.getItem('kitchen')
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')
export const key=joined&&(!current||current===joined||confirm('Switch to the linked kitchen? Save your current sync link first.'))?joined:current||random()
localStorage.setItem('kitchen',key)

let db=null
try{
  db=await openDB('mise',2,{
    upgrade(d,oldVersion){
      if(oldVersion<1)d.createObjectStore('kitchens')
      if(oldVersion<2){
        d.createObjectStore('meta')
        d.createObjectStore('records')
      }
    },
    blocked(){document.querySelector('main').textContent='Close older Mise tabs to finish updating.'},
    blocking(){db?.close();db=null}
  })
}catch{}

const storage=db?{
  async load(k){
    const range=IDBKeyRange.bound([k,''],[k,[]],false,true)
    const tx=db.transaction(['meta','records'],'readonly')
    const [meta,rows]=await Promise.all([
      tx.objectStore('meta').get(k),
      tx.objectStore('records').getAll(range)
    ])
    await tx.done
    if(meta||rows.length)return unpackRecords(meta?.rev||0,rows)
    const legacy=await db.get('kitchens',k)
    if(!legacy)return blankState()
    const state={
      rev:legacy.rev||0,
      data:legacy.data||{},
      versions:legacy.versions||{},
      dirty:legacy.dirty||{},
      conflicts:legacy.conflicts||{}
    }
    try{
      const allIds=new Set([
        ...Object.keys(state.data),
        ...Object.keys(state.versions),
        ...Object.keys(state.dirty),
        ...Object.keys(state.conflicts)
      ])
      const mtx=db.transaction(['meta','records','kitchens'],'readwrite')
      const mStore=mtx.objectStore('meta')
      const rStore=mtx.objectStore('records')
      for(const id of allIds){
        const rec=packRecord(state,id)
        if(rec)rStore.put(rec,[k,id])
      }
      mStore.put({rev:state.rev},k)
      mtx.objectStore('kitchens').delete(k)
      await mtx.done
    }catch{}
    return state
  },
  async write(k,records,rev,forceRev=false){
    if(!db)return
    const stores=rev!==null?['meta','records']:['records']
    const tx=db.transaction(stores,'readwrite')
    const rStore=tx.objectStore('records')
    for(const {id,rec} of records){
      if(rec)rStore.put(rec,[k,id])
      else rStore.delete([k,id])
    }
    if(rev!==null){
      const mStore=tx.objectStore('meta')
      if(forceRev){
        mStore.put({rev},k)
      }else{
        const cur=await mStore.get(k)
        const nextRev=Math.max(cur?.rev||0,rev)
        mStore.put({rev:nextRev},k)
      }
    }
    await tx.done
  }
}:null

const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('mise-'+key):null
const clockKey='mise-sync-at:'+key
const sharedClock={
  get:()=>localStorage.getItem(clockKey),
  set:v=>localStorage.setItem(clockKey,String(v))
}

export let status='Connecting'

const client=createSyncClient({
  key,
  storage,
  fetch:(url,init)=>fetch(url,init),
  channel,
  locks:navigator.locks||null,
  sharedClock,
  isHidden:()=>document.hidden,
  isOnline:()=>navigator.onLine,
  onStatus:(nextStatus,refresh)=>{
    status=nextStatus
    window.dispatchEvent(new CustomEvent('kitchen',{detail:refresh}))
  },
  onQuotaError:()=>alert('Device storage full. Keep this page open and reconnect.')
})

await client.init()

export const get=(id,fallback)=>client.get(id,fallback)
export const entries=prefix=>client.entries(prefix)
export const conflicts=()=>client.conflicts()
export const auth=()=>client.auth()
export const save=changes=>client.save(changes)
export const resolve=(id,mine)=>client.resolve(id,mine)
export const sync=()=>client.sync()

addEventListener('online',()=>client.onOnline())
addEventListener('offline',()=>client.onOffline())
document.addEventListener('visibilitychange',()=>client.onVisibilityChange())
addEventListener('pagehide',()=>client.onPageHide())
addEventListener('pointerdown',()=>client.markActive(),{passive:true})
addEventListener('keydown',()=>client.markActive(),{passive:true})
addEventListener('focus',()=>client.markActive(),{passive:true})
