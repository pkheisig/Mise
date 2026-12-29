// Some Android WebViews expose AbortController but no AbortSignal.timeout.
export function deadline(ms){
  if(typeof AbortSignal.timeout==='function')return AbortSignal.timeout(ms)
  const controller=new AbortController()
  setTimeout(()=>controller.abort(),ms)
  return controller.signal
}

const encoder=new TextEncoder()
const IDLE_STEPS=[20000,30000,45000,60000,120000]

export function sameValue(a,b){
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false
  const aArr=Array.isArray(a)
  if(aArr!==Array.isArray(b))return false
  if(aArr){
    if(a.length!==b.length)return false
    for(let i=0;i<a.length;i++)if(!sameValue(a[i],b[i]))return false
    return true
  }
  const keysA=Object.keys(a)
  const keysB=Object.keys(b)
  if(keysA.length!==keysB.length)return false
  for(let i=0;i<keysA.length;i++){
    const k=keysA[i]
    if(!Object.hasOwn(b,k)||!sameValue(a[k],b[k]))return false
  }
  return true
}

export function blankState(){
  return {rev:0,data:{},versions:{},dirty:{},conflicts:{}}
}

export function packRecord(state,id){
  const rec={id}
  let hasAny=false
  if(Object.hasOwn(state.data,id)&&state.data[id]!==undefined){rec.v=state.data[id];hasAny=true}
  if(Object.hasOwn(state.versions,id)){rec.r=state.versions[id];hasAny=true}
  if(Object.hasOwn(state.dirty,id)){rec.d=state.dirty[id];hasAny=true}
  if(Object.hasOwn(state.conflicts,id)){rec.c=state.conflicts[id];hasAny=true}
  return hasAny?rec:null
}

export function unpackRecords(rev,rows){
  const state=blankState()
  state.rev=Number.isSafeInteger(rev)&&rev>=0?rev:0
  for(const rec of rows){
    if(!rec||typeof rec.id!=='string')continue
    if(Object.hasOwn(rec,'v')&&rec.v!==undefined)state.data[rec.id]=rec.v
    if(Object.hasOwn(rec,'r'))state.versions[rec.id]=rec.r
    if(Object.hasOwn(rec,'d'))state.dirty[rec.id]=rec.d
    if(Object.hasOwn(rec,'c'))state.conflicts[rec.id]=rec.c
  }
  return state
}

export function createSyncClient(opts){
  const {
    key,
    storage,
    fetch:fetchImpl,
    channel=null,
    locks=null,
    sharedClock=null,
    isHidden=()=>false,
    isOnline=()=>true,
    onStatus=()=>{},
    onQuotaError=()=>{},
    now=()=>Date.now(),
    randomUUID=()=>crypto.randomUUID(),
    setTimeout:setTimeoutImpl=globalThis.setTimeout.bind(globalThis),
    clearTimeout:clearTimeoutImpl=globalThis.clearTimeout.bind(globalThis),
    random=Math.random,
    config={}
  }=opts

  const cfg={
    saveDebounceMs:180,
    againDelayMs:80,
    idleSteps:IDLE_STEPS,
    activeWindowMs:60000,
    visibleCooldownMs:5000,
    peerDedupMs:4000,
    requestTimeoutMs:14000,
    keepaliveMaxBytes:60000,
    maxBatchCount:180,
    maxBatchBytes:800000,
    maxSingleRecordBytes:880000,
    errorBaseMs:2000,
    errorMaxMs:60000,
    ...config
  }

  const tabId=randomUUID()
  const authHeaders={Authorization:'Bearer '+key}
  let state=blankState()
  const byPrefix=new Map()
  let status='Connecting'
  let saveTimer=null
  let pollTimer=null
  let againTimer=null
  let inflight=null
  let pendingExplicit=false
  let pendingWriteSync=false
  let lastSyncAt=0
  let lastActiveAt=now()
  let lastRemoteChangeAt=0
  let idleLevel=0
  let errorCount=0
  let lastQuotaAlertAt=0
  let supportsGetSync=true
  let disposed=false

  // Incremental persistence batching
  const pendingPersistIds=new Set()
  let pendingPersistRev=false
  let pendingPersistForceRev=false
  let persistScheduled=false
  let persistChain=Promise.resolve()

  function indexSet(id,value){
    const idx=id.indexOf(':')
    if(idx<=0)return
    const prefix=id.slice(0,idx)
    const sub=id.slice(idx+1)
    if(value!=null){
      let map=byPrefix.get(prefix)
      if(!map){map=new Map();byPrefix.set(prefix,map)}
      map.set(sub,value)
    }else{
      const map=byPrefix.get(prefix)
      if(map){
        map.delete(sub)
        if(map.size===0)byPrefix.delete(prefix)
      }
    }
  }

  function rebuildIndex(){
    byPrefix.clear()
    for(const [id,val] of Object.entries(state.data))indexSet(id,val)
  }

  function setData(id,value){
    state.data[id]=value
    indexSet(id,value)
  }

  function hasUnsyncedDirty(){
    for(const id of Object.keys(state.dirty)){
      if(!Object.hasOwn(state.conflicts,id))return true
    }
    return false
  }

  function conflictIds(){
    return Object.keys(state.conflicts)
  }

  function signal(nextStatus,refresh=false){
    const changed=nextStatus!==status||refresh
    status=nextStatus
    if(changed)onStatus(status,refresh)
  }

  function readSharedSyncAt(){
    if(!sharedClock)return lastSyncAt
    try{
      const v=Number(sharedClock.get()||0)
      if(Number.isFinite(v)&&v>lastSyncAt)lastSyncAt=v
    }catch{}
    return lastSyncAt
  }

  function recordSyncAt(ts){
    if(ts>lastSyncAt)lastSyncAt=ts
    if(sharedClock){
      try{sharedClock.set(lastSyncAt)}catch{}
    }
  }

  function schedulePersist(ids,revChanged=false,forceRev=false){
    if(!storage)return
    if(ids){for(const id of ids)pendingPersistIds.add(id)}
    if(revChanged)pendingPersistRev=true
    if(forceRev)pendingPersistForceRev=true
    if(!pendingPersistIds.size&&!pendingPersistRev)return
    if(!persistScheduled){
      persistScheduled=true
      queueMicrotask(()=>{
        persistScheduled=false
        flushPersistNow()
      })
    }
  }

  function flushPersistNow(){
    if(!storage||(!pendingPersistIds.size&&!pendingPersistRev))return persistChain
    const ids=[...pendingPersistIds]
    const revToWrite=pendingPersistRev?state.rev:null
    const forceRev=pendingPersistForceRev
    pendingPersistIds.clear()
    pendingPersistRev=false
    pendingPersistForceRev=false
    const records=ids.map(id=>({id,rec:packRecord(state,id)}))
    persistChain=persistChain.then(()=>storage.write(key,records,revToWrite,forceRev)).catch(()=>{
      const t=now()
      if(t-lastQuotaAlertAt>30000){
        lastQuotaAlertAt=t
        onQuotaError()
      }
    })
    return persistChain
  }

  function broadcast(msg){
    if(!channel)return
    try{channel.postMessage({from:tabId,...msg})}catch{}
  }

  function clearTimers(){
    if(saveTimer!==null){clearTimeoutImpl(saveTimer);saveTimer=null}
    if(pollTimer!==null){clearTimeoutImpl(pollTimer);pollTimer=null}
    if(againTimer!==null){clearTimeoutImpl(againTimer);againTimer=null}
  }

  function nextPollDelay(){
    if(errorCount>0){
      const base=Math.min(cfg.errorMaxMs,cfg.errorBaseMs*(2**Math.min(errorCount-1,5)))
      return Math.round(base*(1+random()*0.15))
    }
    const t=now()
    if(t-lastActiveAt<cfg.activeWindowMs||t-lastRemoteChangeAt<cfg.activeWindowMs){
      idleLevel=0
    }
    const base=cfg.idleSteps[Math.min(idleLevel,cfg.idleSteps.length-1)]
    const jitter=channel?Math.round(random()*1500):0
    return base+jitter
  }

  function schedulePoll(){
    if(disposed)return
    if(pollTimer!==null){clearTimeoutImpl(pollTimer);pollTimer=null}
    if(isHidden()||!isOnline())return
    const delay=nextPollDelay()
    pollTimer=setTimeoutImpl(()=>{
      pollTimer=null
      return runSync({reason:'poll'})
    },delay)
  }

  function markActive(){
    const t=now()
    if(t-lastActiveAt<1000)return
    lastActiveAt=t
    if(idleLevel>0){
      idleLevel=0
      if(pollTimer!==null)schedulePoll()
    }
  }

  function applySyncPayload(result,sent,persistLocal){
    const conflictSet=new Set(result.conflicts||[])
    const touched=new Set()
    let refresh=false
    const rows=result.rows||[]
    for(const row of rows){
      const {id,value,rev}=row
      state.versions[id]=rev
      touched.add(id)
      if(Object.hasOwn(state.dirty,id)){
        const isSent=sent&&Object.hasOwn(sent,id)
        if(conflictSet.has(id)||!isSent){
          if(!sameValue(state.data[id],value)){
            if(!sameValue(state.conflicts[id],value))refresh=true
            state.conflicts[id]=value
            continue
          }
          // Local dirty value already matches remote value!
          delete state.conflicts[id]
          if(!isSent||state.dirty[id]===sent[id])delete state.dirty[id]
          continue
        }
        if(state.dirty[id]!==sent[id])continue
      }
      if(!sameValue(state.data[id],value))refresh=true
      setData(id,value)
      delete state.conflicts[id]
    }
    if(result.applied&&typeof result.applied==='object'){
      for(const [id,rev] of Object.entries(result.applied)){
        state.versions[id]=rev
        touched.add(id)
      }
    }
    if(sent){
      for(const [id,nonce] of Object.entries(sent)){
        if(nonce===state.dirty[id]&&!conflictSet.has(id)){
          delete state.dirty[id]
          touched.add(id)
        }
      }
    }
    const revChanged=Number.isSafeInteger(result.rev)&&result.rev>state.rev
    if(revChanged)state.rev=result.rev
    if(persistLocal&&(touched.size||revChanged))schedulePersist(touched,revChanged)
    return {refresh,touched,revChanged}
  }

  function buildUpdateBatch(maxBytes){
    const updates=[]
    const sent={}
    let bytes=36 // overhead for {"since":...,"compact":true,"updates":[]}
    let more=false
    for(const [id,nonce] of Object.entries(state.dirty)){
      if(Object.hasOwn(state.conflicts,id))continue
      const x={id,rev:state.versions[id]||0,value:state.data[id]}
      const itemBytes=encoder.encode(JSON.stringify(x)).length+1
      if(updates.length>0&&(updates.length>=cfg.maxBatchCount||bytes+itemBytes>maxBytes)){
        more=true
        break
      }
      if(updates.length===0&&bytes+itemBytes>cfg.maxSingleRecordBytes){
        // Record exceeds absolute transport cap; do not spin infinitely.
        continue
      }
      if(updates.length===0&&bytes+itemBytes>maxBytes){
        more=true
        break
      }
      bytes+=itemBytes
      updates.push(x)
      sent[id]=nonce
    }
    return {updates,sent,more}
  }

  async function fetchReadOnly(since){
    if(supportsGetSync){
      const r=await fetchImpl('/api/sync?since='+since,{
        method:'GET',
        headers:authHeaders,
        signal:deadline(cfg.requestTimeoutMs)
      })
      if(r.status!==404&&r.status!==405)return r
      supportsGetSync=false
    }
    return fetchImpl('/api/sync',{
      method:'POST',
      headers:{...authHeaders,'Content-Type':'application/json'},
      body:JSON.stringify({since,updates:[],compact:true}),
      signal:deadline(cfg.requestTimeoutMs)
    })
  }

  async function recover409(){
    const r=await fetchReadOnly(0)
    if(r.status===204){
      const touched=new Set(Object.keys(state.data))
      state.rev=0
      state.versions={}
      state.conflicts={}
      for(const id of Object.keys(state.data)){
        if(!Object.hasOwn(state.dirty,id))state.dirty[id]=randomUUID()
      }
      schedulePersist(touched,true,true)
      broadcast({type:'reset',rev:0,rows:[],at:now()})
      return {refresh:false,recoveredDirty:hasUnsyncedDirty()}
    }
    if(!r.ok)throw new Error('HTTP '+r.status)
    const remote=await r.json()
    const remoteMap=new Map()
    for(const row of remote.rows||[])remoteMap.set(row.id,row)
    const touched=new Set()
    let refresh=false
    for(const [id,row] of remoteMap){
      state.versions[id]=row.rev
      touched.add(id)
      if(Object.hasOwn(state.dirty,id)&&!sameValue(state.data[id],row.value)){
        state.conflicts[id]=row.value
        refresh=true
      }else{
        if(!sameValue(state.data[id],row.value))refresh=true
        setData(id,row.value)
        delete state.dirty[id]
        delete state.conflicts[id]
      }
    }
    for(const id of Object.keys(state.data)){
      if(!remoteMap.has(id)){
        delete state.versions[id]
        delete state.conflicts[id]
        if(!Object.hasOwn(state.dirty,id))state.dirty[id]=randomUUID()
        touched.add(id)
      }
    }
    state.rev=remote.rev||0
    schedulePersist(touched,true,true)
    broadcast({type:'reset',rev:state.rev,rows:remote.rows||[],at:now()})
    return {refresh,recoveredDirty:hasUnsyncedDirty()}
  }

  async function executeNetworkSync(reason,keepalive){
    const force=reason==='explicit'
    const dirty=hasUnsyncedDirty()

    if(isHidden()&&!keepalive)return
    if(!isOnline()&&!force){
      signal('Offline')
      return
    }
    if(reason==='poll'&&!dirty){
      const elapsed=now()-readSharedSyncAt()
      if(elapsed<cfg.peerDedupMs){
        schedulePoll()
        return
      }
    }
    if(reason==='visible'&&!dirty){
      const elapsed=now()-readSharedSyncAt()
      if(elapsed<cfg.visibleCooldownMs){
        schedulePoll()
        return
      }
    }

    const runBody=async()=>{
      // Re-check after acquiring cross-tab lock in case a peer tab just synced!
      const stillDirty=hasUnsyncedDirty()
      if(!stillDirty&&!force&&(reason==='poll'||reason==='visible'||reason==='online')){
        const elapsed=now()-readSharedSyncAt()
        if(elapsed<cfg.peerDedupMs){
          if(status==='Connecting'||status==='Retry sync'||status==='Offline'){
            signal(conflictIds().length?'Review changes':'Synced')
          }
          schedulePoll()
          return
        }
      }

      let again=false
      try{
        const maxBytes=keepalive?cfg.keepaliveMaxBytes:cfg.maxBatchBytes
        const {updates,sent,more}=stillDirty?buildUpdateBatch(maxBytes):{updates:[],sent:{},more:false}
        if(keepalive&&updates.length===0)return

        let r
        if(updates.length===0){
          r=await fetchReadOnly(state.rev)
        }else{
          const init={
            method:'POST',
            headers:{...authHeaders,'Content-Type':'application/json'},
            body:JSON.stringify({since:state.rev,updates,compact:true})
          }
          if(keepalive)init.keepalive=true
          else init.signal=deadline(cfg.requestTimeoutMs)
          r=await fetchImpl('/api/sync',init)
        }

        if(r.status===409){
          const rec=await recover409()
          errorCount=0
          recordSyncAt(now())
          again=rec.recoveredDirty
          signal(conflictIds().length?'Review changes':again?'Saving':'Synced',rec.refresh)
          return
        }

        if(r.status===204){
          errorCount=0
          const ts=now()
          recordSyncAt(ts)
          if(reason==='poll'&&ts-lastActiveAt>=cfg.activeWindowMs&&ts-lastRemoteChangeAt>=cfg.activeWindowMs){
            idleLevel=Math.min(idleLevel+1,cfg.idleSteps.length-1)
          }
          broadcast({type:'polled',rev:state.rev,at:ts})
          signal(conflictIds().length?'Review changes':hasUnsyncedDirty()?'Saving':'Synced',false)
          return
        }

        if(!r.ok)throw new Error('HTTP '+r.status)
        const result=await r.json()
        errorCount=0
        const ts=now()
        const {refresh,touched,revChanged}=applySyncPayload(result,updates.length?sent:null,true)
        recordSyncAt(ts)
        const remoteChanged=(result.rows&&result.rows.length>0)
        if(remoteChanged){
          lastRemoteChangeAt=ts
          idleLevel=0
        }else if(reason==='poll'&&updates.length===0&&ts-lastActiveAt>=cfg.activeWindowMs&&ts-lastRemoteChangeAt>=cfg.activeWindowMs){
          idleLevel=Math.min(idleLevel+1,cfg.idleSteps.length-1)
        }
        again=more||hasUnsyncedDirty()
        if(updates.length||remoteChanged||revChanged||touched.size){
          let broadcastRows=result.rows||[]
          if(result.applied&&updates.length){
            const extra=[]
            for(const u of updates){
              if(Object.hasOwn(result.applied,u.id)){
                extra.push({id:u.id,rev:result.applied[u.id],value:u.value})
              }
            }
            if(extra.length)broadcastRows=[...broadcastRows,...extra]
          }
          broadcast({
            type:'synced',
            rev:result.rev,
            rows:broadcastRows,
            applied:result.applied||null,
            conflicts:result.conflicts||[],
            sent:updates.length?sent:null,
            at:ts
          })
        }else{
          broadcast({type:'polled',rev:state.rev,at:ts})
        }
        signal(conflictIds().length?'Review changes':again?'Saving':'Synced',refresh)
      }catch{
        again=false
        errorCount++
        signal(isOnline()?'Retry sync':'Offline')
      }finally{
        if(again&&!keepalive&&!disposed){
          if(againTimer!==null)clearTimeoutImpl(againTimer)
          againTimer=setTimeoutImpl(()=>{
            againTimer=null
            runSync({reason:'again'})
          },cfg.againDelayMs)
        }else{
          schedulePoll()
        }
      }
    }

    if(locks&&typeof locks.request==='function'&&!keepalive){
      await locks.request('mise-sync-'+key,runBody)
    }else{
      await runBody()
    }
  }

  function runSync({reason='explicit',keepalive=false}={}){
    if(disposed)return Promise.resolve()
    if(inflight){
      if(reason==='explicit'){
        pendingExplicit=true
        return inflight.then(()=>inflight||undefined)
      }
      if(reason==='save'||reason==='again'||reason==='online')pendingWriteSync=true
      return inflight
    }
    const p=(async()=>{
      try{
        await executeNetworkSync(reason,keepalive)
      }finally{
        inflight=null
        if(!disposed){
          if(pendingExplicit){
            pendingExplicit=false
            pendingWriteSync=false
            runSync({reason:'explicit'})
          }else if(pendingWriteSync&&hasUnsyncedDirty()&&isOnline()&&!isHidden()){
            pendingWriteSync=false
            runSync({reason:'save'})
          }
        }
      }
    })()
    inflight=p
    return p
  }

  function handleMessage(msg){
    if(!msg||msg.from===tabId)return
    if(msg.type==='local'&&Array.isArray(msg.items)){
      let refresh=false
      for(const item of msg.items){
        const {id,value,nonce,resolved}=item
        if(!sameValue(state.data[id],value))refresh=true
        setData(id,value)
        delete state.conflicts[id]
        if(resolved==='remote')delete state.dirty[id]
        else if(nonce)state.dirty[id]=nonce
      }
      signal(conflictIds().length?'Review changes':hasUnsyncedDirty()?'Saving':'Synced',refresh)
      return
    }
    if(msg.type==='polled'){
      if(msg.at)recordSyncAt(msg.at)
      if(msg.rev>state.rev&&!inflight){
        runSync({reason:'catchup'})
      }else{
        if(status==='Connecting'||status==='Retry sync'||status==='Offline'){
          signal(conflictIds().length?'Review changes':hasUnsyncedDirty()?'Saving':'Synced',false)
        }
        schedulePoll()
      }
      return
    }
    if(msg.type==='synced'){
      if(msg.at)recordSyncAt(msg.at)
      const {refresh}=applySyncPayload({
        rev:msg.rev,
        rows:msg.rows||[],
        applied:msg.applied||undefined,
        conflicts:msg.conflicts||[]
      },msg.sent||null,false)
      if(msg.rows&&msg.rows.length){
        lastRemoteChangeAt=msg.at||now()
        idleLevel=0
      }
      signal(conflictIds().length?'Review changes':hasUnsyncedDirty()?'Saving':'Synced',refresh)
      schedulePoll()
      return
    }
    if(msg.type==='reset'){
      if(msg.at)recordSyncAt(msg.at)
      const remoteMap=new Map()
      for(const row of msg.rows||[])remoteMap.set(row.id,row)
      let refresh=false
      for(const [id,row] of remoteMap){
        state.versions[id]=row.rev
        if(!sameValue(state.data[id],row.value))refresh=true
        setData(id,row.value)
        delete state.dirty[id]
        delete state.conflicts[id]
      }
      for(const id of Object.keys(state.versions)){
        if(!remoteMap.has(id))delete state.versions[id]
      }
      state.rev=msg.rev||0
      signal(conflictIds().length?'Review changes':hasUnsyncedDirty()?'Saving':'Synced',refresh)
      schedulePoll()
    }
  }

  if(channel)channel.onmessage=e=>handleMessage(e?.data??e)

  async function init(){
    if(storage){
      const loaded=await storage.load(key)
      if(loaded){
        state=loaded
        rebuildIndex()
      }
    }
    schedulePoll()
  }

  function get(id,fallback){
    return state.data[id]??fallback
  }

  function entries(prefix){
    if(prefix.includes(':')){
      const head=prefix+':'
      return Object.entries(state.data)
        .filter(([id,val])=>id.startsWith(head)&&val!=null)
        .map(([id,val])=>[id.slice(head.length),val])
    }
    const map=byPrefix.get(prefix)
    return map?Array.from(map.entries()):[]
  }

  function save(changes){
    if(!changes||typeof changes!=='object')return
    const changedItems=[]
    const touchedIds=[]
    for(const [id,value] of Object.entries(changes)){
      const hadConflict=Object.hasOwn(state.conflicts,id)
      if(!hadConflict&&Object.hasOwn(state.data,id)&&sameValue(state.data[id],value))continue
      const nonce=randomUUID()
      setData(id,value)
      state.dirty[id]=nonce
      delete state.conflicts[id]
      touchedIds.push(id)
      changedItems.push({id,value,nonce})
    }
    if(!changedItems.length)return
    lastActiveAt=now()
    idleLevel=0
    schedulePersist(touchedIds,false)
    broadcast({type:'local',items:changedItems})
    signal(conflictIds().length?'Review changes':'Saving')
    if(saveTimer!==null)clearTimeoutImpl(saveTimer)
    saveTimer=setTimeoutImpl(()=>{
      saveTimer=null
      runSync({reason:'save'})
    },cfg.saveDebounceMs)
  }

  function resolve(id,mine){
    if(!Object.hasOwn(state.conflicts,id))return
    if(mine){
      save({[id]:state.data[id]})
      return
    }
    const remoteValue=state.conflicts[id]
    setData(id,remoteValue)
    delete state.conflicts[id]
    delete state.dirty[id]
    lastActiveAt=now()
    idleLevel=0
    schedulePersist([id],false)
    broadcast({type:'local',items:[{id,value:remoteValue,resolved:'remote'}]})
    signal(conflictIds().length?'Review changes':hasUnsyncedDirty()?'Saving':'Synced',true)
  }

  function onOnline(){
    errorCount=0
    lastActiveAt=now()
    idleLevel=0
    runSync({reason:'online'})
  }

  function onOffline(){
    if(pollTimer!==null){clearTimeoutImpl(pollTimer);pollTimer=null}
    if(hasUnsyncedDirty()||status==='Connecting'||status==='Retry sync')signal('Offline')
  }

  function onVisibilityChange(){
    if(isHidden()){
      if(pollTimer!==null){clearTimeoutImpl(pollTimer);pollTimer=null}
      flushPersistNow()
      if(hasUnsyncedDirty()&&isOnline()&&!inflight){
        if(saveTimer!==null){clearTimeoutImpl(saveTimer);saveTimer=null}
        runSync({reason:'hide',keepalive:true})
      }
    }else{
      lastActiveAt=now()
      idleLevel=0
      runSync({reason:'visible'})
    }
  }

  function onPageHide(){
    flushPersistNow()
    if(hasUnsyncedDirty()&&isOnline()&&!inflight){
      if(saveTimer!==null){clearTimeoutImpl(saveTimer);saveTimer=null}
      runSync({reason:'hide',keepalive:true})
    }
  }

  function dispose(){
    disposed=true
    clearTimers()
    if(channel)channel.onmessage=null
  }

  return {
    init,
    get,
    entries,
    conflicts:conflictIds,
    auth:()=>({...authHeaders}),
    save,
    resolve,
    sync:()=>runSync({reason:'explicit'}),
    getStatus:()=>status,
    getState:()=>state,
    flushPersist:flushPersistNow,
    markActive,
    onOnline,
    onOffline,
    onVisibilityChange,
    onPageHide,
    handleMessage,
    dispose
  }
}
