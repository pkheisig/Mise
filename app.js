import {deadline} from './sync-core.js'
import {rankPairs} from './pairing.js'
import {planSupply,matchMeals,menuSnapshot,unusedPacks} from './planning.js'
import './product-photos.js'
import {productName} from './product-names.js'
import {marketBrowser} from './market-ui.js'
import {storeLabel,productLink} from './markets.js'
import {basketEstimate,basketLines,cartDraft} from './basket.js'
import {balance,metrics,nutrients,rankValue} from './library.js'
import {sorts,selectRecipes,foodName,limits,appliances,swapOffers,wholeThighs} from './library.js'
import {List,LayoutGrid,Settings2,SlidersHorizontal,Star,Plug,Moon,Sun,Monitor,ArrowDownWideNarrow} from 'lucide'
import {Lock,LockOpen,ScanBarcode,Sparkles,ChefHat,BookOpen,CalendarDays,ShoppingBasket,ChartNoAxesColumn,Package,Cloud,CloudOff,Search,Plus,Minus,ArrowUpRight,ArrowRight,ChevronLeft,ChevronRight,X,Heart,Clock3,Check,Trash2,Pencil,Copy,RefreshCw,Download,ArrowLeftRight,Utensils,Camera,ShoppingCart,TriangleAlert} from 'lucide'
import QR from 'qrcode'
import {batchBook,chickenIds,prepSummary,chickenSplit,cookSession,chickenView,completeChicken} from './batch.js'
import {workflow,cookingBoard,sharedBases} from "./cook.js"
import {batchCapacity,remainingMeals,cheapest,dateAt,monday,week,starter,budget,combine,totals,slots,macros,sumItems} from './model.js'
import {key,status,sync,conflicts,resolve,get,save,entries,auth} from './sync.js'
import {validRecord} from './validate.js'
import {itemPath,nutrients as readNutrients} from './ah.js'
const $=s=>document.querySelector(s), D=$('dialog'), main=$('main')
import originals from './public/recipes.json'
import {withValues,recipeBook,valueWeek} from './value.js'
const base=withValues(originals)
import foods from './public/products.json'
import extra from './public/alternatives.json'
import micro from './public/micros.json'
for(const r of base)r.image??=r.id+'.jpg'
const uid=()=>crypto.randomUUID()
const dict=list=>Object.fromEntries(list.map(x=>[x.id,x]))
const esc=s=>String(s??'').replace(/[<>"'&]/g,c=>'&#'+c.charCodeAt(0)+';')
const num=(n,d=1)=>n==null?'—':Number(n.toFixed(d)).toLocaleString('en-GB',{maximumFractionDigits:d})
const money=n=>'€'+n.toFixed(2)
const date=(d,weekday=false)=>new Date(d+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',weekday:weekday?'short':undefined})
const icons={Recipes:BookOpen,Plan:CalendarDays,Shop:ShoppingBasket,Diary:ChartNoAxesColumn,Products:Package}
const icon=(i,size=19)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${i.map(([tag,a])=>`<${tag} ${Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')}/>`).join('')}</svg>`
const btn=(a,t,cls='',label='')=>`<button type="button" class="${cls}" data-do="${esc(a)}" ${label?'aria-label="'+esc(label)+'" title="'+esc(label)+'"':''}>${t}</button>`
const link=(url,t,cls='')=>`<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${t} ${icon(ArrowUpRight,16)}</a>`
const sourceLink=(p,compact=false)=>{
 const href=productLink(p)
 if(!href)return ''
 const text=p.listing?p.retailer==='nl-lidl'?'Boodschaapje':storeLabel(p.retailer):'Open Food Facts'
 return link(href,compact?'<span class="srOnly">'+esc(text)+'</span>':esc(text))
}
const ah=(p,t='View at AH')=>p.url&&itemPath(p.url)?link('https://www.ah.nl'+itemPath(p.url),t||'<span class="srOnly">Open '+esc(short(p))+' at AH</span>'):sourceLink(p,!t)
const pic=r=>r.image?`<img draggable="false" loading="lazy" src="${esc(r.image.startsWith('data:image/jpeg;base64,')?r.image:'/images/'+r.image)}" alt="">`:icon(Utensils,32)
const thumb=p=>`<mise-pack class="thumb" data-src="${esc(p.image||'')}">${icon(Package)}</mise-pack>`
const join=(l,f)=>l.map(f).join('')
let page='Recipes',filter='All',query='',sort='Default',day=dateAt(),R,P,foodsById,dates,all,weekly,counts,stock,selected,portions,returnFn,draft,editIndex,initial,toastTimer
let cached=new WeakMap()
const info=(items,pantry)=>{
 if(pantry)return totals(items,P,micro,pantry)
 if(!cached.has(items))cached.set(items,totals(items,P,micro))
 return cached.get(items)
}
const retailer=p=>p.retailer&&p.retailer!=='nl-ah'?' · '+storeLabel(p.retailer):''
const short=p=>productName(p)+retailer(p)
const feed=()=>get('feed:ah')
const cartQty=p=>dates.includes(feed()?.cartWeek||feed()?.cartDate)?feed()?.cart.find(x=>x.sku===sku(p))?.quantity||0:0

const amount=(p,q)=>num(q,2)+' '+p.unit
const storedPlan=d=>get('plan:'+d,week(get('start:week',dateAt())).includes(d)?(get('start:week')?starter:budget)(week(d).indexOf(d)):[])
const plan=d=>storedPlan(d).filter(x=>Object.hasOwn(R,x.id))
const missingRecipes=ds=>ds.some(d=>storedPlan(d).some(x=>!Object.hasOwn(R,x.id)))
const log=d=>get('log:'+d,[])
function data(){
  R={...dict(base),...Object.fromEntries(entries('recipe'))}
  foodsById=dict([...foods,...extra]);P={...foodsById,...Object.fromEntries(entries('product'))}
  for(const [id,r] of Object.entries(R))if(r.items.some(([k])=>!Object.hasOwn(P,k)))delete R[id]
  cached=new WeakMap()
  const ahData=feed()
  if(ahData)for(const p of Object.values(P)){
   const id=sku(p),price=ahData.prices[id]
   if(price>0&&!get('product:'+p.id))P[p.id]={...p,price,date:ahData.priceDates?.[id]||p.date}
  }
  stock={...Object.fromEntries(entries('stock')),...get('pantry:'+monday(day),{})}
  dates=week(day);all=dates.flatMap(plan)
  weekly=info(combine(all,R),stock)
  counts=sumItems(all.map(x=>[x.id,x.qty]))
}
function toast(msg){
  const t=$('#toast');if(D.open)D.append(t);else document.body.append(t);t.textContent=msg;clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('#toast').textContent='',2900)
}
function modal(title,body,wide=false){
  document.body.append($('#toast'));D.className=wide?'wide':''
  D.innerHTML=`<div class="top"><h2>${esc(title)}</h2>${btn('close',icon(X),'round','Close')}</div>${body}`
  if(!D.open)D.showModal()
  D.scrollTop=0
}
function done(changes,msg='Saved'){
 const affected=Object.keys(changes).filter(k=>k.startsWith('plan:')).map(k=>k.slice(5))
 if(missingRecipes(affected)){
  toast('Reload Mise before changing this week')
  return false
 }
 save(changes);D.close();render();if(msg)toast(msg)
 return true
}
const nav=(p)=>`<button data-go="${p}" ${page===p?'aria-current="page"':''}>${icon(icons[p])}${p}</button>`
function state(){
 document.documentElement.dataset.sync=status
 const label=$('#syncState')
 if(label)label.textContent=status
}
function render(){
  data();state()
  $('nav').innerHTML=join(Object.keys(icons),nav)
  if(['Plan','Shop','Diary'].includes(page)&&missingRecipes(dates)){
   main.innerHTML=heading(page==='Plan'?'Meal plan':page==='Shop'?'Shopping list':'Diary',weekBar(page==='Diary'))+`<p>Some planned recipes are unavailable on this device.</p>${btn('refreshApp',icon(RefreshCw)+'Reload Mise','primary')}`
   return
  }
  main.innerHTML=({Recipes:recipes,Plan:planner,Shop:shop,Diary:diary,Products:catalog})[page]()
}
const heading=(title,actions='')=>`<div class="spread heading"><h1>${title}</h1>${actions}</div>`
const weekBar=(single=false)=>`<div class="week">${btn('prev',icon(ChevronLeft),'round','Previous')}${btn('today',single?date(day,true):date(dates[0])+' – '+date(dates[6]),'','Today')}${btn('next',icon(ChevronRight),'round','Next')}</div>`
const search=(id,ph,val='')=>`<label class="search">${icon(Search)}<input type="search" aria-label="${ph}" id="${id}" placeholder="${ph}" value="${esc(val)}"></label>`
const metric=(name,value)=>`<span><b>${value}</b>${name}</span>`
const summary=(t,q=1)=>`<div class="summary nutritionSummary">${[['kcal','kcal'],['protein','Protein (g)'],['carbs','Carbs (g)'],['fat','Fat (g)'],['fiber','Fibre (g)']].map(([k,label])=>metric(label,t.n[k]==null?'—':num(t.n[k]/q,k==='kcal'?0:1)+(t.missing[k]?'*':''))).join('')}</div>`
const matches=(p,q)=>[p.id,p.generic,p.name,short(p),p.url,p.barcode,storeLabel(p.retailer)].join(' ').toLowerCase().includes(q.toLowerCase().trim())
function details(t,open=false){
 const rows=fields=>join(Object.entries(fields),([id,[label,u]])=>`<div class="spread line"><span>${esc(label)}${t.missing[id]?` <small>${t.lines.length-t.missing[id].length}/${t.lines.length} foods</small>`:''}</span><b>${t.n[id]==null?'—':num(t.n[id],id==='kcal'?0:2)+' '+u}</b></div>`)
 return `<details ${open?'open':''}><summary>Nutrition</summary>
 <p>* Partial totals show the number of foods with data. A dash means no data.</p>
 ${rows(macros)}<h3>Vitamins & minerals</h3><p>Generic ${link(micro.url,'food composition estimates')} before cooking. Liquids approximate 1 g/ml.</p>${rows(micro.fields)}</details>`
}
let planRow=null,picking=null,filters={},mode=localStorage.getItem('mise-theme')||'system'
const preferences=()=>get('prefs:display',{})
const rated=id=>get('rating:'+id,0)
const saved=id=>get('heart:'+id,false)
const filterCount=f=>(f.include?.length||0)+(f.exclude?.length||0)+[...Object.keys(limits),'inStock','appliance'].filter(k=>f[k]).length
let budgetView
const showBudget=()=>budgetView??(weeklyBudget()<100&&get('prefs:generator',{}).useValue!==false)
const results=f=>selectRecipes({recipes:filter==='Saved'?R:recipeBook(R,showBudget()),products:P,info:items=>f.inStock?info(items,stock):info(items),rated,saved,filters:f,query,slot:filter,sort})
const picker=(name,values,current,label)=>`<label>${label}<select name="${name}">${join(values,v=>opt(v,v,current))}</select></label>`
function badges(){
 const pairs=[...['include','exclude'].flatMap(k=>(filters[k]||[]).map(id=>[k,id,(k==='exclude'?'No ':'')+(P[id]?foodName(P[id]):id)])),
 ...Object.entries(limits).filter(([k])=>filters[k]).map(([k,l])=>[k,'',l+' '+filters[k]]),
 ...(filters.appliance?[['appliance','',filters.appliance]]:[]),...(filters.inStock?[['inStock','','In stock']]:[])]
 return pairs.length?`<div class="badges">${join(pairs,([k,id,text])=>btn('clearOne '+k+' '+id,esc(text)+icon(X,14),'soft','Remove '+text))}${btn('resetFilters','Clear')}</div>`:''
}
function filterUI(f=filters){
 const choices=Object.values(P).filter(p=>!p.generic||!P[p.generic]||p.generic===p.id).sort((a,b)=>foodName(a).localeCompare(foodName(b)))
 modal('Filters',`<form id="filters">
 <div class="pair">${join(Object.entries(limits),([k,l])=>field(l,k,f[k]||'',`type="number" min="0" step="${['minutes','rating','ingredients'].includes(k)?1:'any'}" ${k==='rating'?'max="5"':''} placeholder="Any"`))}</div>
 <div class="pair">${picker('appliance',['Any',...Object.keys(appliances)],f.appliance,'Equipment')}
 <label class="inline"><input name="inStock" type="checkbox" ${f.inStock?'checked':''}>In stock</label></div>
 <h3>Ingredients</h3>${search('ingredientSearch','Find ingredient')}
 <div class="choices foods">${join(choices,p=>`<div class="spread food" data-text="${esc((foodName(p)+' '+p.name+' '+p.id).toLowerCase())}"><span>${esc(foodName(p))}</span><div class="segment">${join(['include','exclude'],k=>`<label><input type="checkbox" name="${k}" value="${p.id}" ${f[k]?.includes(p.id)?'checked':''}>${k==='include'?'Include':'Avoid'}</label>`)}</div></div>`)}</div>
 <div class="footer">${btn('resetDraft','Reset','soft')}<button class="primary grow" id="showResults"></button></div></form>`)
 updateCount()
}
function readFilters(){
 const form=new FormData($('#filters')), f={}
 for(const k of Object.keys(limits))if(+form.get(k)>0)f[k]=+form.get(k)
 if(form.get('appliance')!=='Any')f.appliance=form.get('appliance')
 if(form.get('inStock'))f.inStock=true
 for(const k of ['include','exclude'])f[k]=form.getAll(k)
 return f
}
function updateCount(){
 const list=results(readFilters()),n=picking?.ideas?ideaList(list).length:list.length
 $('#showResults').textContent='Show '+n+' recipe'+(n===1?'':'s')
}
const androidVersion=Number(navigator.userAgent.match(/\bMiseAndroid\/(\d+)/)?.[1]||0)
let available=0,refreshReady=false,checking
const currentApp=document.querySelector('script[type=module]').getAttribute('src')
function apkControl(){
 if(available>androidVersion)return `<a href="/native/update" class="soft full">${icon(Download)}Update Mise · 1.${available}</a>`
 if(refreshReady)return btn('refreshApp',icon(RefreshCw)+'Reload Mise','soft full')
 return btn('checkApk',icon(RefreshCw)+'Check for updates','soft full')
}
async function releaseInfo(){
 for(let attempt=0;attempt<2;attempt++){
  try{
   const url='/android/latest.json'+(attempt?'?retry='+Date.now():'')
   const response=await fetch(url,{cache:'no-store',signal:deadline(6000)})
   if(!response.ok)throw Error()
   const release=await response.json()
   if(!Number.isSafeInteger(release.versionCode)||release.versionCode<=0)throw Error()
   return release
  }catch(err){
   if(attempt||!navigator.onLine)throw err
  }
 }
}
async function checkApk(manual=false){
 if(!androidVersion)return
 if(manual&&$('#apkControl button'))$('#apkControl button').textContent='Checking…'
 const request=checking??=releaseInfo()
 try{
  const {versionCode,app}=await request
  available=versionCode
  refreshReady=!!app&&app!==currentApp
  $('#updateApk')?.remove()
  if(available>androidVersion||refreshReady){
   const action=available>androidVersion?'<a class="soft" id="updateApk" href="/native/update">Update</a>':'<button class="soft" id="updateApk" data-do="refreshApp">Reload</button>'
   $('#preferences').insertAdjacentHTML('beforebegin',action)
  }else if(manual)toast('Mise is up to date')
 }catch{
  if(manual)toast(navigator.onLine?'Can’t reach Mise. Check your connection and retry.':'Offline. Reconnect to check for updates.')
 }finally{
  if(checking===request)checking=null
  if($('#apkControl'))$('#apkControl').innerHTML=apkControl()
 }
}
if(androidVersion){
 checkApk()
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkApk()})
 addEventListener('online',()=>checkApk())
}
const batchToggle=p=>`<label class="inline"><input name="batchChicken" type="checkbox" ${p.batchChicken?'checked':''}>One chicken prep</label>`
function settings(){
 const p=preferences(),g=get('prefs:generator',{})
 modal('Settings',`<form id="settings">
 <div class="segment themes">${join([['system',Monitor],['light',Sun],['dark',Moon]],([k,s])=>`<label><input type="radio" name="theme" value="${k}" ${mode===k?'checked':''}>${icon(s,17)}${k[0].toUpperCase()+k.slice(1)}</label>`)}</div>
 <div class="pair">${picker('order',sorts,p.order,'Recipe order')}${picker('layout',['Grid','List'],p.layout,'Layout')}</div>
 <label class="inline"><input type="checkbox" name="discounts" ${p.discounts!==false?'checked':''}>Suggest cheaper packs</label>
 <h3>Weekly planner</h3>${batchToggle(g)}<div class="pair">
 ${field('Budget (€)','budget',g.budget??100,'type="number" min="1" max="10000" step=".01" required')}
 ${field('Max minutes','maxMinutes',g.maxMinutes??60,'type="number" min="1" max="1440" required')}
 ${field('Daily kcal','kcal',g.kcal??3000,'type="number" min="1" max="20000" required')}
 ${field('Daily protein (g)','protein',g.protein??150,'type="number" min="0" max="1000" required')}
 </div><label>Minimum rating<select name="minRating">${join([0,1,2,3,4,5],v=>opt(v,v?v+' stars or more':'Any',g.minRating||0))}</select></label>
 ${androidVersion?`<div id="apkControl">${apkControl()}</div>`:''}
 <button type="button" class="soft full" data-do="sync">${icon(Cloud)}Sync devices <small id="syncState">${esc(status)}</small></button>
 ${btn('connections',icon(Plug)+'MCP connections','soft full')}
 <button class="primary full">Save settings</button></form>`)
}
function stars(id){
 return `<div class="stars" role="group" aria-label="Your rating">${join([1,2,3,4,5],n=>btn('rate '+id+' '+n,icon(Star,21),n<=rated(id)?'gold':'',n+' stars'))}${rated(id)?btn('rate '+id+' 0',icon(X,15),'','Clear rating'):''}</div>`
}
async function connectionApi(method='GET',body){
 const res=await fetch('/api/connections',{method,headers:{...auth(),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
 if(!res.ok)throw Error('Connection unavailable')
 return res.json()
}
async function connections(){
 modal('MCP connections','<p>Loading…</p>')
 try{
  const {grants}=await connectionApi()
  if(!D.open||!D.querySelector('.top')?.textContent.includes('MCP'))return
  modal('MCP connections',`<div class="spread line">Endpoint${btn('copyEndpoint',icon(Copy)+'Copy URL','soft')}</div>
   ${join(grants,x=>`<div class="spread line"><b>${esc(x.name)}<small>${x.scope==='read'?'Read only':x.scope==='bridge'?'Basket transfer':'Read and edit'}</small></b>${btn('revoke '+x.id,'Revoke','soft')}</div>`)}
   <form id="connect">${field('Client name','name','','maxlength="40" required')}<label>Access<select name="scope"><option value="read">Read only</option><option value="write">Read and edit</option></select></label><button class="primary full">Create token</button></form>`)
 }catch{toast('Connect to Mise and try again')}
}
async function manage(method,body){
 try{
  const {token}=await connectionApi(method,body)
  if(token){
   modal('Private token',`<label>Bearer token<input readonly type="password" id="token"></label>${btn('copyToken',icon(Copy)+'Copy token','primary full')}${btn('connections','Done','soft full')}`)
   $('#token').value=token
  }else connections()
 }catch{toast('Connection unavailable')}
}
document.addEventListener('input',e=>{
 const x=e.target
 if(x.id==='find-preferred'||x.id==='find-excluded'){
  x.closest('details').querySelectorAll('.choices label').forEach(row=>row.hidden=!row.textContent.toLowerCase().includes(x.value.trim().toLowerCase()))
 }
 if(x.id==='ingredientSearch')D.querySelectorAll('.food').forEach(row=>row.hidden=!row.dataset.text.includes(x.value.trim().toLowerCase()))
 if(x.form?.id==='filters'){
  if(x.closest('.food')&&x.checked)x.closest('.food').querySelectorAll('input').forEach(y=>{if(y!==x)y.checked=false})
  updateCount()
 }
 if(x.name==='theme'){mode=x.value;localStorage.setItem('mise-theme',mode);window.applyTheme()}
})
D.addEventListener('close',()=>{if(!D.open&&$('#token'))$('#token').value=''})

function otherMeals(){
 return dates.flatMap(d=>plan(d).filter((_,i)=>!picking?.original||d!==picking.date||i!==Number(picking.index)))
}
function weekSupply(){
 const meals=otherMeals()
 return planSupply({products:P,stock,needed:combine(meals,R),released:picking?.original?combine([picking.original],R):[],
  cart:dates.includes(feed()?.cartWeek||feed()?.cartDate)?feed().cart:[],
  overrides:overrides(),always:staples(),bought:id=>get('bought:'+dates[0]+'.'+id,0)})
}
function ideaControls(){
 const free=weekSupply().free
 if(picking.ingredient&&!free[picking.ingredient])picking.ingredient=''
 const ids=Object.keys(free).sort((a,b)=>short(P[a]).localeCompare(short(P[b])))
 return `<div class="tools ideaTools"><label><select aria-label="Use ingredient" id="useIngredient">${opt('','All leftovers',picking.ingredient)}${join(ids,id=>opt(id,short(P[id])+' · '+amount(P[id],free[id]),picking.ingredient))}</select></label>
 <div class="stepper">${btn('ideaQty -1',icon(Minus,16),'round','Fewer portions')}<b>${num(picking.qty,2)} ${picking.qty===1?'portion':'portions'}</b>${btn('ideaQty 1',icon(Plus,16),'round','More portions')}</div></div>`
}
function ideaList(list){
 const supply=weekSupply()
 const excluded=get('prefs:generator',{}).excluded||[]
 const fits=matchMeals(supply,list.map(([r])=>r),{qty:picking.qty,omit:picking.original?.id,ingredient:picking.ingredient,excluded})
 const order=new Map(fits.map((f,i)=>[f.id,{...f,position:i}]))
 const rows=list.filter(([r])=>order.has(r.id)).map(([r,t])=>[r,t,order.get(r.id)])
 if(sort==='Best fit')rows.sort((a,b)=>a[2].position-b[2].position)
 return rows
}
function fitDetail(p,fit,supply){
 const used=fit.used.find(x=>x.id===p.id),added=fit.added.find(x=>x.id===p.id)
 const parts=[]
 if(used)parts.push('Uses '+num(used.q,2)+' of '+amount(p,supply.free[p.id]))
 if(added)parts.push('Buy '+added.packs+' × '+amount(p,p.size))
 if(fit.short.includes(p.id))parts.push('Check stock')
 return parts.join(' · ')
}
function fitLabel(fit){
 const cost=fit.delta<0?'Save '+money(-fit.delta):fit.delta?'+'+money(fit.delta):'No extra cost'
 const detail=fit.short.length?'Check '+short(P[fit.short[0]])+(fit.short.length>1?' +'+(fit.short.length-1):''):
  fit.added.length?fit.added.reduce((n,x)=>n+x.packs,0)+' extra pack'+(fit.added.length===1&&fit.added[0].packs===1?'':'s'):'Fits existing packs'
 return `<small class="rank">${esc(detail)}${fit.short.length&&!fit.delta?'':' · '+cost}</small>`
}


function budgetToggle(){
 return filter==='Saved'?'':`<button type="button" class="soft budgetView" data-do="budgetView" aria-pressed="${showBudget()}">€ Budget</button>`
}
function recipes(){
 return `<div class="library ${picking?'picking':''}"><section>${picking?`<div class="pickHead">${btn('cancelPick',icon(ChevronLeft),'round','Back to '+picking.page.toLowerCase())}<h1>${picking.ideas?(picking.original?'Swap with leftovers':'Use leftovers'):picking.original?'Swap':'Add'} · ${date(picking.date,true)}</h1></div>`:heading('Recipes',`<div class="tools">${budgetToggle()}${btn('new',icon(Plus)+'<span>New recipe</span>','primary newRecipe','New recipe')}</div>`)}
 ${picking?.ideas?ideaControls():''}
 <div class="tools finder">${search('search','Search recipes',query)}
 ${btn('filters',icon(SlidersHorizontal)+'Filters'+(filterCount(filters)?' '+filterCount(filters):''),filterCount(filters)?'primary':'soft')}
 <label class="sorting">${icon(ArrowDownWideNarrow)}<select id="sort" aria-label="Sort recipes">${join(picking?.ideas?['Best fit',...sorts]:all.length||sort==='Pairs well'?['Default','Pairs well',...sorts.slice(1)]:sorts,v=>opt(v,v,sort))}</select></label>
 ${btn('layout',preferences().layout==='List'?icon(LayoutGrid):icon(List),'soft layoutSwitch',preferences().layout==='List'?'Grid view':'List view')}</div><div id="activeSort">${sort!=='Default'?esc(sort):''}</div>${badges()}
 ${picking?`<div class="spread">${budgetToggle()}${!picking.ideas?btn('ideas','Use leftovers'+icon(ChevronRight,16),'basketLink'):''}</div>`:''}
 <div class="tabs">${join(['All',...slots,'Saved'],v=>btn('filter '+v,(v==='Saved'?icon(Heart,16):'')+v,v===filter?'active':'',v))}</div>
 <div class="grid ${preferences().layout==='List'?'compact':''}" id="results">${cards()}</div></section><aside>${picking?'':sidePlan()}</aside></div>`
}
const weeklyBudget=()=>get('prefs:generator',{}).budget??100
const dayName=d=>date(d,true).slice(0,3)
const dayNumber=d=>Number(d.slice(-2))
function sidePlan(){
 if(missingRecipes(dates))return btn('goto Plan','Review missing recipes','soft full')
 const estimate=basketEstimate(myCart())
 return `<div class="spread"><h2>Meal plan</h2>${btn('goto Plan',icon(ArrowRight),'round','Open plan')}</div>${weekBar()}
 <div class="dropWeek">${join(dates,d=>{
  const meals=plan(d)
  return `<div class="dropDay" data-drop="${d}">
   ${btn('openDay '+d,`${dayName(d)} <b>${dayNumber(d)}</b>`,'dayStamp','Open '+date(d,true))}
   <div class="dropMeals grow">
   ${meals.length?join(meals.slice(0,4),x=>btn('schedule '+x.id,pic(R[x.id]),'tiny','Change portions of '+R[x.id].title))+(meals.length>4?btn('openDay '+d,'+'+(meals.length-4)):''):'<span class="emptyDay">Drop meal</span>'}</div>
   ${btn('add '+d,icon(Plus,17),'round','Add meal on '+date(d,true))}</div>`
 })}</div>
 <div class="sideTools"><div class="weekTools">${btn('generate now',icon(Sparkles)+'Build a week','soft')}${btn('presets','Menus','soft')}</div>
 ${btn('reviewCart',icon(ShoppingBasket)+'Basket <b>'+money(estimate.total)+'</b>','primary full')}</div>`
}
let dragging
function finishDrag(){
 dragging=null
 $('.dropDay.over')?.classList.remove('over')
 main.classList.remove('dragging')
}
main.addEventListener('dragstart',e=>{
 const card=e.target.closest('[data-dish]')
 if(!card||picking||!matchMedia('(min-width:981px)').matches)return
 dragging=card.dataset.dish
 e.dataTransfer.effectAllowed='copy'
 e.dataTransfer.setData('text/plain',R[dragging].title)
 main.classList.add('dragging')
})
main.addEventListener('dragover',e=>{
 if(!dragging)return
 const row=e.target.closest('[data-drop]')
 if(row!==$('.dropDay.over'))$('.dropDay.over')?.classList.remove('over')
 if(!row)return
 e.preventDefault()
 e.dataTransfer.dropEffect='copy'
 row.classList.add('over')
})
main.addEventListener('drop',e=>{
 const row=e.target.closest('[data-drop]'),id=dragging
 if(!row||!id)return
 e.preventDefault()
 finishDrag()
 if(R[id])quickMeal(id,1,row.dataset.drop,true)
})
document.addEventListener('dragend',finishDrag)

function rankLine(r,t){
 const v=rankValue(sort,r,t,rated),key=metrics[sort]?.[0]
 if(!key&&!['Balance score','Protein per €','Fewest ingredients'].includes(sort))return ''
 const label=key?nutrients[key][0]:sort==='Fewest ingredients'?'Ingredients':sort
 return `<small class="rank">${label} ${v==null?'—':num(v,2)+(key?' '+nutrients[key][1]+(t.missing[key]?'*':''):sort==='Balance score'?'/100':sort==='Protein per €'?' g':'')}</small>`
}
function nutrientPanel(r,t,q){
 const score=balance(t)
 return `<details class="nutrition"><summary>Vitamins, minerals & macros</summary>
 <div class="nutrow"><span></span><b>Per portion</b><b>${num(q,2)} × batch</b></div>
 ${join(Object.entries(nutrients),([k,[l,u]])=>{
  const partial=t.missing[k]?.length||0
  const fmt=f=>t.n[k]==null?'—':num(t.n[k]*f,2)+' '+u+(partial?'*':'')
  return `<div class="nutrow"><span>${l}${partial?`<small>${t.lines.length-partial}/${t.lines.length} foods</small>`:''}</span><b>${fmt(1)}</b><b>${fmt(q)}</b></div>`
 })}
 <p>* Partial estimate. Generic matches use uncooked weights where applicable.</p>
 <details><summary>Sources</summary>${join(t.lines,({p})=>`<p><b>${esc(short(p))}</b><br>${esc(micro.foods[p.generic||p.id]?.match||'Product data only')}</p>`)}</details></details>
 <details class="score"><summary>Balance score · ${score==null?'Incomplete':score+'/100'}</summary>
 <p>Mise’s own comparison per 500 kcal. Up to 25 points each for 25 g protein, 6 g fibre and 150 g vegetables or pulses. Salt earns 25 points up to 1 g, dropping to zero at 2 g. Missing values leave this score blank.</p></details>`
}

function pairsFor(list,anchor){
 return rankPairs({list,anchor,omit:picking?.original?.id,products:P,planned:otherMeals().map(m=>R[m.id]),prefs:get('prefs:generator',{}),rated,saved})
}
function companions(r){
 if(picking)return ''
 const book=recipeBook(R,!!r.original||(!R['value-'+r.id]&&showBudget()))
 const matches=pairsFor(Object.values(book).map(x=>[x,info(x.items)]),r).slice(0,3)
 if(!matches.length)return ''
 return `<details class="companions"><summary>Pairs well with<span>${join(matches,({r})=>`<span class="tiny">${pic(r)}</span>`)}</span></summary>${join(matches,({r,t,reason})=>`<div class="row">
 <button class="grow name" data-do="recipe ${r.id}"><span class="tiny">${pic(r)}</span><span>${esc(r.title)}<small>${esc(reason)} · ${money(t.cost)}</small></span></button>
 ${btn('quick '+r.id,icon(Plus,20),'round','Plan '+r.title)}</div>`)}</details>`
}
function cards(){
 const filtered=results(filters)
 const list=picking?.ideas?ideaList(filtered):sort==='Pairs well'?pairsFor(filtered).map(({r,t,reason})=>[r,t,null,reason]):filtered
 return join(list,([r,t,fit,reason])=>`<article data-dish="${r.id}" draggable="${!picking}">
 <button class="cover" data-do="recipe ${r.id}" aria-label="${esc(r.title)}">${pic(r)}<span class="minutes">${icon(Clock3,14)} ${r.minutes} min</span></button>
 ${btn('quick '+r.id,icon(picking?.original?ArrowLeftRight:Plus,22),'round quickPlan',(picking?.original?'Swap for ':'Plan ')+r.title)}
 ${btn('heart '+r.id,icon(Heart),'round heart '+(get('heart:'+r.id)?'liked':''),'Save '+r.title)}
 <div class="spread caption"><button class="title" data-do="recipe ${r.id}">${esc(r.title)}</button><strong>${money(t.cost)}${fit?' / portion':''}</strong></div>
 ${reason?`<small class="rank">${esc(reason)}</small>`:fit?fitLabel(fit):rankLine(r,t)}<small>${rated(r.id)?`<b class="grade">★ ${rated(r.id)}</b> `:''}${num(t.n.kcal,0)} kcal${t.missing.kcal?'*':''} · ${num(t.n.protein,0)} g protein${t.missing.protein?'*':''}</small></article>`)||`<div><p>${picking?.ideas?'No meals use these leftovers':'No matching recipes'}</p>${btn('resetFilters','Clear filters','soft')}</div>`
}
function recipe(id,q){
 selected=id
 const r=R[id], t=info(r.items)
 portions=q??picking?.qty??picking?.original?.qty??(picking?1:undefined)??counts.find(([i])=>i===id)?.[1]??1
 const supply=picking?.ideas?weekSupply():null
 const fit=supply?.estimate(r.items,portions)
 const batch=info(r.items.map(([i,v])=>[i,v*portions]),stock)
 const original=r.original&&id==='value-'+r.original?R[r.original]:r,alt=original&&R['value-'+original.id]
 const pair=alt&&original&&alt.original===original.id
 modal(r.title,`<div class="split"><section><div class="hero">${pic(r)}</div>
 <div class="spread total">${icon(Clock3)}<span class="grow">${r.minutes} min</span>${pair?stars(id):`<b>${money(t.cost)} / portion</b>`}</div>
 ${pair?`<div class="segment editions">${join([original,alt],x=>`<button type="button" data-do="edition ${x.id}" aria-pressed="${x.id===id}">${x===alt?'Budget':'Original'} ${money(info(x.items).cost)}</button>`)}</div>`:stars(id)}
 ${summary(t)}${nutrientPanel(r,t,portions)}
 <div class="tools wraprow">${btn('cookOne',icon(ChefHat)+'Cook','primary')}${btn('edit',icon(Pencil)+'Edit','soft')}${btn('logrecipe',icon(Plus)+'Log','soft')}${btn('copy',icon(Copy),'round','Duplicate recipe')}</div>
 </section><section>
 <div class="spread"><h3>Portions</h3><div class="stepper">${btn('less',icon(Minus),'round','Fewer portions')}<input type="number" step="0.01" min="0.01" max="100" value="${portions}" id="qty" aria-label="Portions">${btn('more',icon(Plus),'round','More portions')}</div></div>
 <div class="spread total">Batch cost<b>${money(batch.cost)}</b></div>
 <div class="spread">${fit?'Week’s basket':'Packs to buy'}<b>${money(fit?supply.total+fit.delta:batch.checkout)}</b></div>
 ${planRow?btn('updateRow',icon(CalendarDays)+'Update '+date(planRow.d,true),'primary full'):picking?btn('pickDetail '+id,icon(CalendarDays)+(picking.original?'Swap':'Add')+' · '+date(picking.date,true),'primary full'):btn('schedule '+id+' use',icon(CalendarDays)+'Plan portions','primary full')}
 ${companions(r)}
 <h3>Ingredients</h3>${join(batch.lines,({p,q,packs,used})=>`<div class="row">${thumb(p)}<button class="grow name" data-do="inspect ${p.id}">${esc(short(p))}<small>${amount(p,q)}${fit?'<br>'+fitDetail(p,fit,supply):' · '+packs+' × '+amount(p,p.size)}</small></button><span>${money(used)}</span>${ah(p,'')}</div>`)}
 </section></div><h3>Method</h3>${join(r.steps,(s,i)=>`<label class="row step"><input type="checkbox" data-mark="step:${id}.${i}" ${get('step:'+id+'.'+i)?'checked':''}><span>${esc(s)}</span></label>`)}
 <p>${esc(r.keep)}</p>${btn('resetsteps','Reset steps','soft')}`,true)
}
function schedule(id,use){
 const r=R[id],existing=dates.map(d=>plan(d).filter(x=>x.id===id).reduce((s,x)=>s+x.qty,0))
 const total=existing.reduce((s,n)=>s+n,0)
 const chosen=use?portions:total||1
 let pending=chosen
 const order=dates.map((_,i)=>i).sort((a,b)=>Number(existing[b]>0)-Number(existing[a]>0))
 const vals=Array(7).fill(0)
 for(let i of order){vals[i]=Math.min(pending,existing[i]||1);pending-=vals[i]}
 vals[order[0]]=Math.round((vals[order[0]]+pending)*100)/100
 modal(r.title,`<form id="schedule"><input type="hidden" name="id" value="${id}">${join(dates,(d,i)=>`<label class="row"><b class="grow">${date(d,true)}</b><input type="number" name="${d}" value="${Number(vals[i].toFixed(2))}" min="0" max="100" step="0.01" required></label>`)}
 <div class="spread total"><b id="chosen">${num(chosen,2)} ${chosen===1?'portion':'portions'}</b>${btn('zero','Clear','soft')}</div><button class="primary full">Update plan</button></form>`)
}
function planner(){
 const estimate=basketEstimate(myCart())
 return `${heading('Meal plan',weekBar())}<div class="tools wraprow planActions">${btn('generate',icon(Sparkles)+'Build a week','primary')}${btn('cookAll',icon(ChefHat)+'Cook','soft')}${btn('batches','Batches','soft')}${btn('presets','Menus','soft')}</div>
 ${btn('goto Shop',icon(ShoppingBasket)+'<span class="grow">To buy</span>'+money(estimate.total)+' / '+money(weeklyBudget())+icon(ChevronRight,17),'planBasket')}
 <div class="dayStrip jumpWeek">${join(dates,d=>`<button data-do="focusDay ${d}" aria-label="${date(d,true)}" aria-pressed="${day===d}">${dayName(d)}<b>${dayNumber(d)}</b></button>`)}</div>
 <div class="days">${join(dates,d=>{
 const meals=plan(d),t=info(combine(meals,R))
 return `<section id="plan-${d}" class="day ${d===day?'focusDay':''}"><div class="spread"><h2>${date(d,true)}</h2>${btn('add '+d,icon(Plus),'round','Add meal')}</div>
 ${join(meals,(x,i)=>`<div class="row"><button data-do="planned ${d} ${i}" class="grow"><span class="tiny">${pic(R[x.id])}</span><span>${esc(R[x.id].title)}<small>${num(x.qty,2)} × ${R[x.id].slot}</small></span></button>${btn('swap '+d+' '+i,icon(ArrowLeftRight),'round','Swap meal')}${btn('remove '+d+' '+i,icon(X,16),'round','Remove meal')}</div>`)}
 <div class="spread total"><small>${num(t.n.kcal,0)} kcal · ${num(t.n.protein,0)} g protein</small><b>${money(t.cost)}</b></div>
 ${btn('day '+d,'Daily nutrition','soft full')}</section>`
 })}</div>`
}
const overrides=()=>get('cart:'+dates[0],{})
const staples=()=>get('staples:always',{})
const phoneCart=androidVersion>=4
function myCart(lines=weekly.lines,ds=dates){
 return basketLines({lines,products:P,cart:ds.includes(feed()?.cartWeek||feed()?.cartDate)?feed().cart:[],overrides:get('cart:'+ds[0],{}),always:staples(),bought:id=>get('bought:'+ds[0]+'.'+id,0)})
}
function cartChange(changes){
 const y=D.scrollTop
 save(changes);render();reviewCart();D.scrollTop=y
}
let jobTimer
async function transferApi(body){
 const r=await fetch('/api/transfer',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(!r.ok)throw Error('Transfer unavailable')
 return r.json()
}
async function jobState(){
 clearTimeout(jobTimer)
 const status=$('#job'),button=$('[data-do="sendCart"]')
 if(!status||!D.open)return
 if(phoneCart){
  const selected=myCart().some(x=>x.sku&&x.target>0)
  button.disabled=!selected
  if(selected&&!cartDraft(myCart()).length)button.textContent='Recheck AH basket'
  return
 }
 try{
  const {state,connected,summary}=await transferApi({action:'status'})
  if(!status.isConnected||!D.open)return
  const busy=['queued','sending'].includes(state)
  if(!connected){
   status.innerHTML=androidVersion?'<a class="soft full" href="/native/update">Update for phone transfer</a>':btn('sync','Connect to Mac kitchen','soft full')
  }else status.textContent=({queued:'Waiting for Mac…',sending:'Adding packs…',stopped:'Transfer stopped. Check your AH basket.',complete:'Last transfer · '+(summary?.added||0)+(summary?.added===1?' pack added':' packs added'),expired:'Transfer expired. Check your AH basket.'})[state]||''
  button.disabled=busy||!connected||!cartDraft(myCart()).length
  if(busy)jobTimer=setTimeout(jobState,5000)
 }catch{status.innerHTML=btn('retryTransfer','Retry connection','soft full')}
}
function reviewCart(){
 const lines=myCart(),draft=cartDraft(lines)
 const {transfer:total,manual,total:remaining}=basketEstimate(lines),qty=draft.reduce((s,x)=>s+x.target-x.current,0)
 const offers=preferences().discounts!==false?swapOffers(weekly.lines,P).filter(o=>lines.find(x=>x.id===o.from&&x.target>0&&x.target===x.packs&&!x.current)&&!Object.hasOwn(overrides(),o.to)):[]
 modal('Mise basket',`<div class="spread"><b>${date(dates[0])} – ${date(dates[6])}</b>${btn('cartReset','Reset','soft')}</div>
 ${join(offers,({from,to,saving})=>`<div class="spread line basketOffer"><span>${esc(short(P[from]))} → ${esc(short(P[to]))}<small>${amount(P[to],P[to].size)} · ${money(P[to].price)}</small></span>${btn('switchPack '+from+' '+to,'Save '+money(saving),'soft')}</div>`)}
 <div class="tools">${search('extraSearch','Add another product')}</div><div id="extraResults"></div>
 ${join(lines,x=>`<div class="row cartline"><input type="checkbox" aria-label="Include ${esc(short(P[x.id]))}" data-cart="${x.id}" ${x.target?'checked':''}>
 ${thumb(P[x.id])}<div class="grow"><b>${esc(short(P[x.id]))}</b><small>${amount(P[x.id],x.size)} · ${money(x.price)}${x.current?' · '+x.current+' at AH':''}${x.sku?'':' · No AH link'}</small>
 <label class="inline"><input type="checkbox" data-staple="${x.id}" ${staples()[x.id]?'checked':''}>Usually have</label></div>
 <div class="quantity"><input aria-label="Total packs of ${esc(short(P[x.id]))}" type="number" min="0" max="99" data-total="${x.id}" value="${x.target}"><small>${x.sku?'+'+x.delta+' · '+money(x.extra):'Manual'}</small></div></div>`)}
 <div class="footer cartFoot">${manual?`<div class="spread"><b>To buy ${money(remaining)}</b><small>Other stores ${money(manual)}</small></div>`:''}<small id="job" role="status"></small><button type="button" class="primary full" disabled data-do="sendCart">${phoneCart?'Review at AH':'Add to AH'} · ${qty} ${qty===1?'pack':'packs'} · ${money(total)}</button></div>`)
 jobState()
}
if(phoneCart)window.miseBasketResult=(verified,added)=>{
 if(!window.miseBasket||!verified||typeof verified!=='object')return
 const previous=feed()||{prices:{}}
 const known=new Map(previous.cart?.map(x=>[x.sku,x]))
 for(const p of Object.values(P)){
  const id=sku(p)
  if(id&&!known.has(id))known.set(id,{sku:id,name:p.name,url:p.url,image:p.image,price:p.price})
 }
 const cart=Object.entries(verified).filter(([id,q])=>known.has(id)&&Number.isInteger(q)&&q>0&&q<=99)
  .map(([id,quantity])=>({...known.get(id),quantity}))
 const snapshot={...previous,cart,cartDate:dateAt(),cartWeek:dates[0]}
 delete window.miseBasket
 if(validRecord({id:'feed:ah',value:snapshot}))save({'feed:ah':snapshot})
 render()
 if(D.open&&$('#job')){reviewCart();$('#job').textContent=added+(added===1?' pack added':' packs added')}
}
async function sendCart(b){
 if(missingRecipes(dates))return toast('Reload Mise before sending this basket')
 const lines=myCart(),items=cartDraft(lines)
 if(phoneCart){
  const selected=lines.filter(x=>x.sku&&x.target>0)
  if(!selected.length||selected.some(x=>x.target>99))return toast('Check the pack counts')
  if(selected.length>100)return toast('Select up to 100 products')
  if(new Set(selected.map(x=>x.sku)).size!==selected.length)return toast('Check duplicate AH products')
  window.miseBasket=selected.map(({sku,url,target})=>({sku,url,target}))
  location.href='/native/basket'
  return
 }
 if(!items.length||items.some(x=>x.target>99))return toast('Check the pack counts')
 if(!confirm('Add '+items.reduce((s,x)=>s+x.target-x.current,0)+' missing packs to your AH basket?'))return
 b.disabled=true
 try{await transferApi({action:'queue',confirmed:true,items,week:dates[0]});jobState()}
 catch{toast('Could not start transfer');jobState()}
}
document.addEventListener('change',e=>{
 const x=e.target,id=x.dataset.cart||x.dataset.total||x.dataset.staple
 if(!id)return
 const cart={...overrides()},key='cart:'+dates[0]
 if(x.dataset.staple){
  delete cart[id]
  return cartChange({[key]:cart,'staples:always':{...staples(),[id]:x.checked}})
 }
 if(!x.validity.valid||!x.value){x.reportValidity();return reviewCart()}
 cart[id]=x.dataset.cart?(x.checked?Math.max(1,myCart().find(l=>l.id===id).packs):0):+x.value
 cartChange({[key]:cart})
})
document.addEventListener('input',e=>{
 if(e.target.id!=='extraSearch')return
 const q=e.target.value.trim()
 $('#extraResults').innerHTML=q?join(Object.values(P).filter(p=>matches(p,q)).slice(0,6),p=>btn('extra '+p.id,icon(Plus,15)+esc(short(p))+' · '+amount(p,p.size),'soft full')):''
})
D.addEventListener('close',()=>clearTimeout(jobTimer))


function shop(){
 const estimate=basketEstimate(myCart())
 const lines=weekly.lines.sort((a,b)=>Number(!a.packs)-Number(!b.packs)||b.packs*b.p.price-a.packs*a.p.price)
 return `<div class="spread heading shopHead"><h1>Shopping list</h1>${weekBar()}${btn('shopMore','•••','round','Shopping actions')}</div>
 <div class="summary shopping">${metric('Packs',estimate.packs)}${metric('To buy',money(estimate.total))}${metric('Budget',money(weeklyBudget()))}</div>
 <details class="costs"><summary>Cost breakdown</summary>
 <div class="spread line">Ingredients used<b>${money(weekly.cost)}</b></div>
 <div class="spread line">All planned packs<b>${money(weekly.checkout)}</b></div>
 <div class="spread line">To add at AH<b>${money(estimate.transfer)}</b></div>${estimate.manual?`<div class="spread line">Other stores<b>${money(estimate.manual)}</b></div>`:''}</details>
 <div class="tools wraprow shopActions">${btn('reviewCart',icon(ShoppingBasket)+'Send to AH','primary')}${btn('compare','Pack options','soft')}${btn('carry','Carry over','soft')}</div>
 ${btn('ideas','Use leftovers'+icon(ChevronRight,16),'basketLink')}
 ${feed()?btn('basket','Last AH basket · '+esc(feed().cartDate)+icon(ChevronRight,16),'basketLink'):''}
 ${join(lines,l=>{const {p,q,packs,have,left}=l
 return `<div class="row shopline"><input type="checkbox" aria-label="Bought ${esc(short(p))}" data-mark="bought:${dates[0]}.${p.id}" data-packs="${packs}" ${checked(l)?'checked':''} ${!packs?'disabled':''}>
 ${thumb(p)}<button class="grow name" data-do="product ${p.id}">${esc(short(p))}<small>${amount(p,q)} needed · ${amount(p,left)} left${cartQty(p)?` · ${cartQty(p)} in basket`:''}</small></button>
 <label>At home (${p.unit})<input data-stock="${p.id}" type="number" max="10000000" min="0" step="any" value="${have}"></label>
 <div class="price"><b>${money(packs*p.price)}</b><small>${packs} × ${amount(p,p.size)}</small></div>${ah(p,'')}</div>`})||'<p>Add recipes to the plan first.</p>'}`
}
function checked(l,start=dates[0]){return get('bought:'+start+'.'+l.p.id,0)>=l.packs}

function intake(list){
 const n={},missing={},lines=[]
 let cost=0
 for(const x of list){
  for(const [k,v] of Object.entries(x.n))n[k]=(n[k]||0)+v*x.qty
  for(const [k,v] of Object.entries(x.partial)) (missing[k]??=[]).push(...Array(v))
  lines.length+=x.count;cost+=x.cost*x.qty
 }
 return {n,missing,lines,cost}
}
function diary(){
 const list=log(day), t=intake(list), planned=info(combine(plan(day),R)),rest=remainingMeals(plan(day),list,R)
 const days=dates.map(d=>intake(log(d))),max=Math.max(1,...days.map(t=>t.n.protein||0))
 return `${heading('Diary',weekBar(true))}<div class="split"><section>
 ${summary(t)}
 <div class="tools wraprow">${btn('lognew',icon(Plus)+'Log food','primary')}${rest.length?btn('logall',list.length?'Log remaining':'Log plan','soft'):''}</div>
 ${join(list,(x,i)=>`<div class="row"><button class="grow name" data-do="logedit ${i}">${esc(x.title)}<small>${num(x.qty,2)} ${x.unit==='portions'&&x.qty===1?'portion':x.unit} · ${x.n.kcal==null?'—':num(x.n.kcal*x.qty,0)} kcal</small></button>${btn('unlog '+i,icon(X),'round','Remove entry')}</div>`)||(!rest.length?'<p>No meals logged</p>':'')}
 ${rest.length?`<h3>To log</h3>${join(rest,(x,i)=>`<div class="row"><span class="tiny">${pic(R[x.id])}</span><b class="grow">${esc(R[x.id].title)}<small>${num(x.qty,2)} × ${R[x.id].slot}</small></b>${btn('logPlanned '+i,'Log','soft','Log '+R[x.id].title)}</div>`)}`:''}
 ${list.length?details(t):''}</section><section>
 <h2>Planned</h2>${summary(planned)}${details(planned)}
 <h3>Protein logged this week</h3><div class="bars">${join(days,(s,i)=>`<button data-do="day ${dates[i]}"><b>${num(s.n.protein,0)}</b><span style="height:${Math.round(100*(s.n.protein||0)/max)+3}px"></span>${date(dates[i],true).slice(0,3)}</button>`)}</div>
 <p>${num(intake(dates.flatMap(log)).n.protein,0)} g across ${days.filter(t=>t.lines.length).length} logged days</p></section></div>`
}
function logPlan(index){
 const before=log(day),rest=remainingMeals(plan(day),before,R)
 const meals=index===undefined?rest:rest.slice(index,index+1)
 if(!meals.length)return
 const after=[...before,...meals.map(x=>snapshot(x))]
 if(after.length>=500)return toast('Diary full')
 reversible({['log:'+day]:after},{['log:'+day]:before},'Logged')
}
let undo
function reversible(changes,previous,msg){
 if(!done(changes,msg))return
 undo=()=>{
  if(Object.keys(changes).some(k=>JSON.stringify(get(k))!==JSON.stringify(changes[k])))return toast('Changed since saving')
  done(previous,'Undone')
 }
 $('#toast').insertAdjacentHTML('beforeend',btn('undo','Undo'))
 clearTimeout(toastTimer)
 toastTimer=setTimeout(()=>{$('#toast').textContent='';undo=null},7000)
}

function snapshot(x,food=false){
 const r=food?P[x.id]:R[x.id]
 const t=info(food?[[x.id,1]]:r.items)
 return {...(!food&&{recipeId:x.id}),title:food?short(r):r.title,qty:x.qty,unit:food?r.unit:'portions',cost:t.cost,n:t.n,count:t.lines.length,partial:Object.fromEntries(Object.entries(t.missing).map(([k,v])=>[k,v.length]))}
}
function beginPick(date,index,ideas=false){
 const original=plan(date)[index]
 picking={date,index,original,ideas,qty:original?.qty??1,filters,scroll:scrollY,page,filter,query,sort}
 filters={};filter=original?R[original.id].slot:'All';query=''
 sort=preferences().order||'Default'
 if(ideas)sort='Best fit'
 else if(sort==='Default'&&otherMeals().length)sort='Pairs well'
 page='Recipes'
 render();scrollTo(0,0)
}
function endPick(){
 const prev=picking
 picking=null
 page=prev.page;filter=prev.filter;query=prev.query;sort=prev.sort;filters=prev.filters
 D.close();render();scrollTo(0,prev.scroll)
}
function quickMeal(id,qty,d=picking?.date||day,dropped=false){
 const r=R[id],swap=picking?.original
 modal(swap?'Swap meal':'Add to plan',`<form id="quick">
 <input type="hidden" name="id" value="${id}">
 <div class="row"><span class="tiny">${pic(r)}</span><b>${esc(r.title)}<small>${r.minutes} min · ${money(info(r.items).cost)} / portion</small></b></div>
 ${swap?`<h3>${date(d,true)}</h3>`:`<div class="week">${btn('batchWeek -1',icon(ChevronLeft),'round','Previous week')}<b id="batchWeek"></b>${btn('batchWeek 1',icon(ChevronRight),'round','Next week')}</div>
 <div id="batchDays" class="dayStrip"></div>
 <label id="replaceSlot" class="inline"><input name="replace" type="checkbox">Replace ${r.slot.toLowerCase()} on selected days</label>`}
 <div class="spread"><b>${swap?'Portions':'Portions per day'}</b><div class="stepper">${btn('quickStep -1',icon(Minus),'round','Fewer portions')}<input name="qty" aria-label="Portions" type="number" step=".01" min=".01" max="100" required value="${qty}">${btn('quickStep 1',icon(Plus),'round','More portions')}</div></div>
 <div id="batchPrice" aria-live="polite"></div>${swap?'':'<div id="shortcuts"></div>'}
 <div class="footer"><button class="primary full">${swap?'Swap meal':'Add to plan'}</button></div></form>`)
 if(!swap){$('#quick').dataset.split=(!dropped&&!picking)?'yes':'';batchDays(d)}
 else batchPrice()
}
function batchDays(d){
 const days=week(d)
 $('#batchWeek').textContent=date(days[0])+' – '+date(days[6])
 $('#batchDays').innerHTML=join(days,x=>`<label><input type="checkbox" name="days" value="${x}" aria-label="${date(x,true)}" ${x===d?'checked':''}><span>${dayName(x)}<b>${dayNumber(x)}</b></span></label>`)
 batchPrice()
}
function batchPrice(){
 const form=$('#quick')
 if(!form)return
 if(picking?.original){
  const supply=weekSupply(),r=R[form.elements.id.value]
  if(!r||!form.elements.qty.validity.valid){$('#batchPrice').textContent='';return}
  const fit=supply.estimate(r.items,+form.elements.qty.value)
  $('#batchPrice').innerHTML=`<div class="spread">To buy<b>${money(supply.total+fit.delta)} / ${money(weeklyBudget())}</b></div>${fit.short.length?`<small>Check ${esc(fit.short.map(id=>short(P[id])).join(', '))}</small>`:''}`
  return
 }
 const f=new FormData(form),days=f.getAll('days'),qty=Number(f.get('qty')),n=days.length
 const start=form.elements.days[0].value,ds=week(start)
 const r=R[f.get('id')]
 $('#shortcuts').innerHTML=''
 const submit=form.querySelector('button.primary')
 submit.disabled=!n||!form.elements.qty.validity.valid||!r
 if(submit.disabled){$('#batchPrice').textContent=n?'':'Choose a day';return}
 const pantry=start===dates[0]?stock:{...Object.fromEntries(entries('stock')),...get('pantry:'+start,{})}
 const plans=ds.map(plan)
 const original=myCart(info(combine(plans.flat(),R),pantry).lines,ds)
 const before=basketEstimate(original).total
 const occupied=plans.some(list=>list.some(m=>R[m.id].slot===r.slot))
 const toggle=$('#replaceSlot')
 toggle.hidden=!occupied
 if(!occupied)form.elements.replace.checked=false
 const replace=occupied&&f.has('replace')
 const project=chosen=>{
  const meals=plans.map((list,i)=>replace&&chosen.includes(ds[i])?withoutSlot(list,r.slot):list)
  const total=Number((chosen.length*qty).toFixed(2))
  const target=info(combine([...meals.flat(),{id:r.id,qty:total}],R),pantry)
  const cart=myCart(target.lines,ds)
  const price=basketEstimate(cart).total
  const uncovered=cart.filter(l=>r.items.some(([id])=>id===l.id)&&l.packs>l.coveredPacks).map(l=>l.id)
  const capacity=batchCapacity(r.items,cart,pantry,total,id=>get('bought:'+start+'.'+id,0))
  return {price,total,capacity,short:uncovered,delta:Math.round((price-before)*100)/100}
 }
 const {price,total,capacity,short:missing,delta}=project(days)
 const change=amt=>amt>0?'+'+money(amt):amt<0?'−'+money(-amt):'No extra cost'
 const more=Math.min(7,Math.floor(capacity/qty))
 const presets=[...new Set([3,4,7,...(more>1?[more]:[])])].sort((a,b)=>a-b)
 const action=replace?'Replace':'Add'
 if(n===1)$('#shortcuts').innerHTML=join(presets,k=>{
  const first=spanStart(k)
  const projected=project(ds.slice(first,first+k))
  const label=k===7?'Full week':dayName(ds[first])+'–'+dayName(ds[first+k-1])
  return btn('spanDays '+k,`<b>${action} ${k} days</b><span>${label}</span><span>${projected.short.length?'Check packs':!replace&&capacity>=qty*k&&projected.price===price?'Same packs':change(projected.delta)}</span>`,'soft')
 })
 $('#batchPrice').innerHTML=`<div class="spread"><span>${num(total,2)} ${total===1?'portion':'portions'}</span><b>${change(delta)}</b></div>
 <div class="spread"><span>To buy</span><b>${money(price)} / ${money(weeklyBudget())}</b></div>${missing.length?`<small>Check ${esc(missing.map(id=>short(P[id])).join(', '))}</small>`:''}${capacity>total?`<small>Same packs cover ${capacity} portions</small>`:''}`
 submit.textContent=action+' '+num(total,2)+(total===1?' portion':' portions')
}
function withoutSlot(list,slot){
 return list.filter(x=>R[x.id].slot!==slot)
}

function spanStart(n){
 if($('#quick').dataset.split&&[3,4].includes(n))return n===3?4:0
 const boxes=[...$('#batchDays').querySelectorAll('input')]
 return Math.max(0,Math.min(boxes.findIndex(x=>x.checked),7-n))
}
function selectSpan(n){
 const boxes=[...$('#batchDays').querySelectorAll('input')]
 const at=spanStart(n)
 boxes.forEach((box,i)=>box.checked=i>=at&&i<at+n)
 batchPrice()
}

function logResults(q=''){
 const words=q.toLowerCase().trim().split(/\s+/)
 const meals=Object.values(R).filter(r=>words.every(w=>r.title.toLowerCase().includes(w)))
 const foods=Object.values(P).filter(p=>words.every(w=>matches(p,w)))
 return (meals.length?`<h3>Recipes</h3>${join(meals,r=>btn('logDish '+r.id,`<span class="tiny">${pic(r)}</span>${esc(r.title)}${r.original?' · Budget':''}`,'row full'))}`:'')+
  (foods.length?`<h3>Products</h3>${join(foods,p=>btn('logProduct '+p.id,thumb(p)+esc(short(p)),'row full'))}`:'')||'<p>No results</p>'
}
function logFood(id,food=false,d=day,qty=food?100:1){
 if(!id)return modal('Log food',`${search('logSearch','Find recipe or product')}<div id="logResults">${logResults()}</div>`)
 const name=food?short(P[id]):R[id].title
 modal(name,`<form id="choose"><input type="hidden" name="d" value="${d}"><input type="hidden" name="item" value="${food?'p:':''}${id}">
 ${field(food?P[id].unit:'Portions','qty',qty,'type="number" step=".01" min=".01" max="10000" required')}
 <button class="primary full">Log for ${date(d,true)}</button></form>`)
}
const opt=(val,label,selected)=>`<option value="${esc(val)}" ${val===selected?'selected':''}>${esc(label)}</option>`
const field=(label,k,v,attr='')=>`<label>${label}<input name="${k}" value="${esc(v)}" ${attr}></label>`
function edit(r){
 draft=structuredClone(r)
 initial=JSON.stringify(R[r.id])
 modal(r.title?'Edit recipe':'New recipe',`<form id="recipeForm">
 ${field('Recipe name','title',r.title,'required maxlength="95"')}<div class="pair"><label>Meal<select name="slot">${join(slots,s=>opt(s,s,r.slot))}</select></label>
 ${field('Minutes','minutes',r.minutes,'type="number" required min="1" max="1440"')}</div>
 <div class="tools"><label class="upload">${icon(Camera)}Change photo<input type="file" id="photo" accept="image/*"></label>${btn('prompt',icon(Copy)+'Photo prompt','soft')}</div>
 <div id="previewPhoto">${r.image?pic(r):''}</div>
 <h3>Ingredients per portion</h3><div id="ingredients"></div>
 <div class="tools">${btn('ingredient',icon(Plus)+'Ingredient','soft')}${btn('newproduct','New product','soft')}</div>
 <div id="recalc"></div>
 <label>Method, one step per line<textarea name="steps" rows="7" maxlength="16000" required>${esc(r.steps.join('\n'))}</textarea></label>
 ${field('Storage & reheating','keep',r.keep,'maxlength="600"')}
 <button class="primary full">Save recipe</button></form>`)
 inputs()
}
function inputs(){
 const sorted=Object.values(P).sort((a,b)=>short(a).localeCompare(short(b)))
 $('#ingredients').innerHTML=join(draft.items,([id,v],i)=>{
  const choices=sorted.filter(p=>(p.generic||p.id)===(P[id].generic||id))
  const options=arr=>join(arr,p=>opt(p.id,short(p)+' · '+amount(p,p.size)+' · '+money(p.price),id))
  return `<div class="row ingredient"><select aria-label="Product ${i+1}" class="grow" data-pick="${i}"><optgroup label="Pack options">${options(choices)}</optgroup><optgroup label="Other products">${options(sorted.filter(p=>!choices.includes(p)))}</optgroup></select><input aria-label="Amount ${i+1}" data-amount="${i}" value="${v}" type="number" min=".01" max="100000" required step=".01">${P[id].unit}${btn('drop '+i,icon(X,16),'round','Remove ingredient')}</div>`
 })
 recalc()
}
function recalc(){
 const t=info(draft.items)
 $('#recalc').innerHTML=`<h3>${money(t.cost)} per portion</h3>${summary(t)}`
}
const market=marketBrowser({esc,btn,link,opt,money,num,search,thumb,sourceLink,check:icon(Check,15)})
function catalog(){
 const local=btn('scan',icon(ScanBarcode),'soft','Scan barcode')+btn('lookup','Search AH','soft')
 return `${heading('Products',btn('newproduct',icon(Plus)+'New product','primary'))}
 ${market.controls(query,local)}<div id="hits"></div>
 <div id="results" class="${market.id?'':'products'}">${productRows()}</div>`
}
function refreshMarket(partial=false){
 if(page!=='Products')return
 if(partial)$('#results').innerHTML=productRows()
 else render()
}
function productRows(){
 if(market.id)return market.results(query,P)
 return join(Object.values(P).filter(p=>matches(p,query)),p=>`<div class="row prod">${thumb(p)}<button class="grow name" data-do="product ${p.id}">${esc(short(p))}<small>${amount(p,p.size)}${p.source==='Estimate'?' · Estimate':''}</small></button><strong>${money(p.price)}</strong>${ah(p,'')}</div>`)||'<p>No matching products</p>'
}
const credit=p=>p.image?.startsWith('https://images.openfoodfacts.org/')?`<small>Photo © ${sourceLink(p)} contributors · ${link('https://creativecommons.org/licenses/by-sa/3.0/','CC BY-SA 3.0')}</small>`:''
function listing(i){
 const p=market.find(i,P)
 if(p.id)return inspect(p.id)
 const size=p.size?amount(p,p.size):p.label
 const price=p.price==null?'':money(p.price)
 const perUnit=p.price!=null&&p.size?money(p.price*1000/p.size)+(p.unit==='g'?' / kg':' / l'):''
 const nutrients=Object.entries(macros).filter(([k])=>p.n[k]!=null)
 modal(productName(p),`<div class="packDetail row">${thumb(p)}
 <div class="grow"><h2>${esc([price,size].filter(Boolean).join(' · '))}</h2><small>${perUnit}</small>${sourceLink(p)}</div></div>
 <div class="spread line">${esc(storeLabel(p.retailer))}<small>${esc(p.observed)}${p.discount?' · Offer':''}</small></div>
 ${productName(p)!==p.name?`<small>${esc(p.name)}</small>`:''}${credit(p)}${p.barcode?`<div class="spread line">Barcode<small>${esc(p.barcode)}</small></div>`:''}
 ${nutrients.length?`<h3>Per 100 ${p.size?p.unit:'g or ml'}</h3>${join(nutrients,([k,[name,unit]])=>`<div class="spread line">${name}<b>${num(p.n[k],3)} ${unit}</b></div>`)}`:''}
 <div class="footer">${btn('saveListing '+i,icon(Plus)+'Add to my products','primary full')}</div>`)
}
function inspect(id,inside=false){
 const p=P[id], m=micro.foods[p.generic??id]
 modal(short(p),`<div class="row packDetail">${thumb(p)}<b class="grow">${money(p.price)} / ${amount(p,p.size)}</b>${ah(p)}</div>
 ${p.retailer&&p.name!==productName(p)?`<small>${esc(p.name)}</small>`:''}${credit(p)}<p>${esc(p.source==='AH label'?'Albert Heijn':p.source)} · ${esc(p.observed||p.date)}${p.discount?' · Offer':''}${p.barcode?' · '+esc(p.barcode):''}</p><div class="tools">${inside?btn('back',icon(ChevronLeft)+'Recipe','soft'):''}${btn('change '+id,icon(Pencil)+'Edit','primary')}${btn('variant '+id,'New pack','soft')}</div>
 <h3>Per 100 ${p.unit}</h3>${m?`<p>Generic match · ${esc(m.match)}</p>`:''}${details(info([[id,100]]),true)}`)
}
let editingProduct,fromEditor=false
function productForm(p){
 editingProduct=p
 const exists=!!P[p.id]
 modal(exists?'Edit product':'New product',`<form id="productForm">
 ${p.retailer?`<div class="spread line">${sourceLink(p)}<small>${esc([p.source,p.observed,p.discount?'Offer':''].filter(Boolean).join(' · '))}</small></div>`:''}
 ${!p.retailer||p.retailer==='nl-ah'?`<div class="tools">${field('AH product URL','url',p.url,'type="url" placeholder="https://www.ah.nl/…"')}${btn('import','Load','soft')}</div>
 <details><summary>Paste AH product text</summary><textarea id="paste" rows="5" placeholder="Copy the pack details and nutrition table from AH"></textarea>${btn('parse','Read label','soft')}</details>`:'<input type="hidden" name="url" value="">'}
 ${!p.retailer&&p.barcode?link('https://world.openfoodfacts.org/product/'+encodeURIComponent(p.barcode),'Open Food Facts'):''}
 ${field('Name','name',p.name,'required maxlength="150"')}
 <div class="pair">${field('Usable pack size','size',p.size,'required type="number" min=".01" step=".01"')}<label>Unit<select name="unit" ${exists?'disabled':''}>${opt('g','g',p.unit)}${opt('ml','ml',p.unit)}</select></label></div>
 ${field('Price per pack (€)','price',p.price,'required type="number" min="0" step=".01"')}
 <label>Generic nutrient match<select name="generic">${opt('','None',null)}${join(foods.filter(f=>micro.foods[f.id]),f=>opt(f.id,short(f),p.generic??p.id))}</select></label>
 ${p.retailer?btn('estimate','Estimate missing macros','soft'):''}
 <h3>Per 100 g or ml</h3><div class="pair">${join(Object.entries(macros),([k,[l,u]])=>field(l+' ('+u+')',k,p.n?.[k],'type="number" min="0" step="any" '+(['kcal','protein','fat','carbs'].includes(k)?'required':'')))}</div>
 <details><summary>Other nutrients</summary><div class="pair">${join(Object.entries(micro.fields),([k,[l,u]])=>field(l+' ('+u+')',k,p.n?.[k],'type="number" min="0" step="any"'))}</div></details>
 <button class="primary full">Save product</button></form>`)
}
function pasteLabel(){
 const txt=$('#paste').value,f=$('#productForm').elements
 const norm=txt.replace(/(\d),(\d)/g,'$1.$2')
 const m=norm.match(/(?:^|\n)\s*([\d.]+)\s*(kg|kilogram|g|gram|ml|milliliter|l|liter)\b/i)
 if(m){f.size.value=+m[1]*(/^(kg|kilogram|l|liter)$/i.test(m[2])?1000:1);if(!f.unit.disabled)f.unit.value=/^(ml|milliliter|l|liter)$/i.test(m[2])?'ml':'g'}
 const rows=norm.split(/voedingswaarden/i).at(-1).replace(/\n\s*(?=[<\d])/g,' ').split('\n').map(l=>[l])
 const n=readNutrients(rows)
 for(const [k,v] of Object.entries(n))f[k].value=v
 const price=norm.match(/(?:^|\n)\s*€?\s*(\d+)\s*\.\s*(\d\d)\b/)
 if(price)f.price.value=price[1]+'.'+price[2]
 if(!f.name.value||(!P[editingProduct.id]&&f.name.value===query))f.name.value=norm.split('\n').map(l=>l.trim()).find(l=>/^AH [A-Za-z]/.test(l))||f.name.value
 toast(Object.keys(n).length?'Check price, units and drained weight':'No nutrition values found')
}
async function lookup(q,inForm=false){
 const path=itemPath(q)
 if(!q&&!inForm){window.open('https://www.ah.nl/producten','_blank','noopener,noreferrer');return}
 if(!path&&inForm)return toast('Enter an AH product link')
 const existing=Object.values(P).find(p=>path&&itemPath(p.url)?.split('/')[3]===path.split('/')[3])
 if(existing&&(!inForm||existing.id!==editingProduct.id))return productForm(existing)
 const prev=D.querySelector('form')
 try{
  const res=await fetch('/api/ah?q='+encodeURIComponent(q),{headers:auth(),signal:deadline(10000)})
  if(!res.ok)throw Error()
  const x=await res.json()
  if(inForm&&prev!==D.querySelector('form'))return
  if(x.hits&&$('#hits'))$('#hits').innerHTML=join(x.hits,h=>btn('load '+h.url,esc(short(h)),'line full'))
  else if(x.name&&itemPath(x.url))productForm({...x,id:existing?.id||uid(),unit:existing?.unit||x.unit})
 }catch{
  if(inForm){$('#paste').parentElement.open=true;return toast('AH unavailable. Paste the product text below.')}
  if(path)return productForm({id:uid(),url:q,name:path.split('/').pop().replaceAll('-',' ')})
  if($('#hits'))$('#hits').innerHTML=link('https://www.ah.nl/zoeken?query='+encodeURIComponent(q),'Search “'+esc(q)+'” on ah.nl','soft')
 }
}
async function pairing(){
 const url=location.origin+'/#join='+key
 modal('Sync devices',`<p>${esc(status)}</p>
 ${join(conflicts(),id=>`<div class="line"><b>${esc(id)}</b><div class="tools">${btn('local '+id,'Keep here','soft')}${btn('remote '+id,'Use cloud','soft')}</div></div>`)}
 <canvas id="qr"></canvas><p>Scan on your other device. Anyone with the link can read and edit this kitchen.</p>
 <div class="tools wraprow">${btn('share',icon(Copy)+'Copy private link','primary')}${androidVersion?btn('joinKitchen','Join kitchen','soft'):''}${btn('refresh',icon(RefreshCw)+'Sync now','soft')}${btn('export',icon(Download)+'Export data','soft')}</div>`)
 await QR.toCanvas($('#qr'),url,{width:245,margin:2})
}
function exportData(){
 const data={menus:Object.fromEntries(savedMenus()),recipes:Object.values(R),products:Object.values(P),micros:micro,plan:Object.fromEntries([...dates.map(d=>[d,plan(d)]),...entries('plan')]),diary:Object.fromEntries(entries('log')),stock,saved:entries('heart'),checked:entries('bought'),ratings:entries('rating'),preferences:entries('prefs'),pantry:entries('pantry'),cooking:entries('cook')}
 if(androidVersion){window.miseExport=JSON.stringify(data,null,2);location.href='/native/export';return}
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download='mise-'+dateAt()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function go(p){if(picking){filters=picking.filters;picking=null}$('#toast').textContent='';page=p;query='';filter='All';sort=preferences().order||'Default';D.close();render();scrollTo(0,0)}
const copyText=async text=>{try{await navigator.clipboard.writeText(text);toast('Copied')}catch{toast('Allow clipboard access')}}
let photoBusy=false,editorForm
function saveEditor(){
 editorForm=$('#recipeForm')
}
function restoreEditor(){
 fromEditor=false
 if(!editorForm)return
 modal(draft.title?'Edit recipe':'New recipe','')
 D.append(editorForm);inputs();editorForm=null
}
function savedMenus(){
 return entries('menu').filter(([,m])=>m).sort(([,a],[,b])=>a.name.localeCompare(b.name))
}
function menus(){
 const repeat=i=>plan(dateAt(dates[i],-7))
 const preset=(action,label,fn)=>btn(action,label+' · '+money(info(combine(dates.flatMap((_,i)=>fn(i)),R),stock).checkout),'soft full')
 modal('Menus',`<div class="spread"><b>${date(dates[0])} – ${date(dates[6])}</b>${all.length?btn('saveMenu',icon(Plus,17)+'Save week','primary'):''}</div>
 ${join(savedMenus(),([id,m])=>{
  const meals=m.days.flat(),ready=meals.every(x=>R[x.id])
  return `<button class="row menuRow" data-do="menu ${id}"><span class="tiny">${pic(R[meals[0].id]||{})}</span>
   <b class="grow">${esc(m.name)}<small>${num(meals.reduce((sum,x)=>sum+x.qty,0),2)} portions</small></b>
   ${ready?money(info(combine(meals,R),stock).checkout):'Missing recipe'}${icon(ChevronRight,17)}</button>`
 })}
 ${preset('valueWeek','Budget week',valueWeek)}${preset('budget','Classic week',budget)}${preset('starter','Original week',starter)}${dates.some((_,i)=>repeat(i).length)?preset('repeat','Copy last week',repeat):''}`)
}
let menuPreview
function menuDetail(id){
 const m=get('menu:'+id)
 if(!m)return menus()
 menuPreview=JSON.stringify(m)
 const meals=m.days.flat(),ready=meals.every(x=>R[x.id])
 const t=ready?info(combine(meals,R),stock):null
 const groups=[]
 m.days.forEach((list,i)=>{
  const prior=groups.at(-1)
  if(prior&&JSON.stringify(prior.list)===JSON.stringify(list))prior.end=i
  else groups.push({list,start:i,end:i})
 })
 modal(m.name,`<div class="spread">${btn('presets',icon(ChevronLeft,16)+'Menus','soft')}
 <span class="tools">${btn('renameMenu '+id,icon(Pencil),'round','Rename menu')}${btn('deleteMenu '+id,icon(Trash2),'round','Delete menu')}</span></div>
 <div class="spread"><b>${date(dates[0])} – ${date(dates[6])}</b>${ready?money(t.checkout)+' in packs':'Missing recipe'}</div>
 ${join(groups,({list,start,end})=>`<div class="row menuDay"><b>${dayName(dates[start])}${end===start?'':'–'+dayName(dates[end])}</b><div class="grow">${join(list,x=>`<div>${num(x.qty,2)} × ${esc(R[x.id]?.title||'Missing recipe')}</div>`)||'—'}</div></div>`)}
 <div class="footer">${all.length?btn('updateMenu '+id,'Overwrite menu','soft'):''}${ready?btn('applyMenu '+id,'Use menu','primary'):''}</div>`)
}
function menuForm(id=''){
 const previous=get('menu:'+id)
 modal(id?'Rename menu':'Save week',`<form id="menuForm"><input type="hidden" name="key" value="${id}">${field('Menu name','title',previous?.name||'','required maxlength="60" autocomplete="off"')}
 <button class="primary full">Save</button></form>`)
 $('#menuForm [name=title]').focus()
}
function menuAction(action,id){
 const key='menu:'+id,m=get(key)
 if(!m||JSON.stringify(m)!==menuPreview){menus();return toast('Menu changed. Open it again.')}
 if(action==='renameMenu')return menuForm(id)
 if(action==='deleteMenu'){
  if(confirm('Delete '+m.name+'?')){save({[key]:null});menus()}
 }else if(action==='updateMenu'){
  if(all.length&&confirm('Replace '+m.name+' with this week?')){
   save({[key]:menuSnapshot(m.name,dates.map(plan))})
   menuDetail(id)
  }
 }else if(m.days.flat().every(x=>R[x.id]))replaceWeek(i=>m.days[i],true)
 else menuDetail(id)
}


function replaceWeek(fn,keepExtras=false){
 const plans=dates.map((d,i)=>fn(i))
 const needed=combine(plans.flat(),R),cost=info(needed,stock).checkout
 const cart='cart:'+dates[0]
 const plannedItems=new Set([...weekly.lines.map(l=>l.p.id),...needed.map(([id])=>id)])
 const extras=keepExtras?Object.fromEntries(Object.entries(overrides()).filter(([id])=>!plannedItems.has(id))):{}
 if((all.length||Object.keys(overrides()).length)&&!confirm('Replace this week’s meals and basket for an estimated '+money(cost)+'?'))return
 const previous={...Object.fromEntries(dates.map(d=>['plan:'+d,plan(d)])),[cart]:overrides()}
 reversible({...Object.fromEntries(dates.map((d,i)=>['plan:'+d,plans[i]])),[cart]:extras},previous,'Plan updated')
}
function portionChange(q){
 if(!Number.isFinite(q)||q<0.01||q>100)return toast('Choose 0.01 to 100 portions')
 const y=D.scrollTop; recipe(selected,Math.round(q*100)/100);D.scrollTop=y
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-go],[data-do]')
 if(!b)return
 if(b.dataset.go)return go(b.dataset.go)
 const [a,v,i]=b.dataset.do.split(' ')
 const r=R[selected]
 switch(a){
 case 'batches':batches();break
 case 'prompt':copyText(photoPrompt());break
 case 'presets':menus();break
 case 'menu':menuDetail(v);break
 case 'saveMenu':menuForm();break
 case 'renameMenu':case 'updateMenu':case 'applyMenu':case 'deleteMenu':menuAction(a,v);break
 case 'shopMore':modal('Shopping list',btn('copyshop',icon(Copy)+'Copy remaining','soft full')+link('https://www.ah.nl/mijnlijst','Open AH','soft full')+btn('resetshop','Uncheck all','soft full'));break
 case 'reviewCart':reviewCart();break
 case 'cartReset':if(confirm('Reset basket to this week’s plan?'))cartChange({['cart:'+dates[0]]:{}});break
 case 'extra':cartChange({['cart:'+dates[0]]:{...overrides(),[v]:Math.min(99,1+(myCart().find(l=>l.id===v)?.target||0))}});break
 case 'switchPack':cartChange({['cart:'+dates[0]]:{...overrides(),[v]:0,[i]:Math.ceil(weekly.lines.find(l=>l.p.id===v).q/P[i].size)}});break
 case 'retryTransfer':jobState();break
 case 'sendCart':sendCart(b);break
 case 'basket':basket();break
 case 'compare':compare();break
 case 'carry':carry();break
 case 'addCart':{const x=feed().cart.find(x=>x.sku===v);productForm({...x,id:uid()});break}
 case 'generate':suggest();if(v==='now')$('#auto').requestSubmit();break
 case 'criteria':if(!$('#auto').dataset.busy){$('#auto').hidden=false;$('#proposal').innerHTML='';generated=null;D.scrollTop=0}break
 case 'tryTime':$('#auto [name=minutes]').value='15';$('#auto').requestSubmit();break
 case 'reroll':$('#auto').requestSubmit();break
 case 'acceptWeek':if($('#auto')?.dataset.busy)return;replaceWeek(j=>generated.days[j]);break
 case 'cookOne':kitchenSetup(selected);break
 case 'cookAll':kitchenSetup();break
 case 'resume':cookScreen();break
 case 'baseDone':{
  if(JSON.stringify(activeSession())!==JSON.stringify(session))return cookScreen()
  const rows=cookingBoard(session.recipes,session.batches,session.progress)
  const weight=$('#chickenPrep [name=cooked]')?.value
  const group=sharedBases(rows).find(([id])=>id===v)?.[1]||[]
  for(const row of group)session.progress[row.id]={step:1,end:0,active:false}
  save({['cook:'+dates[0]]:session});cookScreen()
  const input=$('#chickenPrep [name=cooked]')
  if(weight&&input){input.value=weight;input.dispatchEvent(new Event('input',{bubbles:true}))}
  break
 }
 case 'finishCook':done({['cook:'+dates[0]]:null},'Session finished');break
 case 'previousStep':case 'startStep':case 'pauseStep':case 'nextStep':cookAction(a,v);break
 case 'scan':scanForm();break
 case 'camera':scan();break
 case 'close':D.close();break
 case 'goto':go(v);break
 case 'today':case 'prev':case 'next':day=a==='today'?dateAt():dateAt(day,(a==='prev'?-1:1)*(page==='Diary'?1:7));render();break
 case 'layout':{
  const prefs=preferences()
  save({'prefs:display':{order:'Default',discounts:true,...prefs,layout:prefs.layout==='List'?'Grid':'List'}})
  render();break
 }
 case 'filter':filter=v;render();document.querySelector('.tabs .active').scrollIntoView({block:'nearest',inline:'nearest'});break
 case 'settings':settings();break
 case 'checkApk':await checkApk(true);break
 case 'refreshApp':{
  if(!navigator.onLine)return toast('Reconnect to reload Mise')
  if(status==='Saving'||status==='Retry sync')await sync()
  if(status!=='Synced')return toast('Sync your changes first')
  sessionStorage.setItem('mise-return',JSON.stringify({page,day}))
  location.replace('/open')
  break
 }
 case 'joinKitchen':{
  const link=prompt('Private Mise link')?.trim()
  if(!link)break
  if(!link.startsWith(location.origin+'/#join=')||!/^#join=[a-f0-9]{64}$/.test(link.slice(location.origin.length+1)))return toast('Invalid link')
  location.hash=link.split('#')[1]
  location.reload()
  break
 }
 case 'connections':connections();break
 case 'copyEndpoint':copyText(location.origin+'/mcp');break
 case 'copyToken':copyText($('#token').value);break
 case 'revoke':if(confirm('Revoke access?'))manage('DELETE',{id:v});break
 case 'budgetView':budgetView=!showBudget();render();break
 case 'edition':recipe(v,portions);break
 case 'filters':filterUI();break
 case 'clearOne':if(i)filters[v]=filters[v].filter(x=>x!==i);else delete filters[v];render();break
 case 'resetDraft':filterUI({});break
 case 'resetFilters':if(sort==='Pairs well')sort='Default';if(picking?.ideas)picking.ingredient='';filters={};query='';filter='All';render();break
 case 'rate':save({['rating:'+v]:+i});D.querySelector('.stars').outerHTML=stars(v);render();break
 case 'heart':save({['heart:'+v]:!get('heart:'+v)});if(filter==='Saved')render();else b.classList.toggle('liked');break
 case 'planned':{
  const x=plan(v)[i]
  planRow={d:v,index:i,...x}
  recipe(x.id,x.qty);break
 }
 case 'recipe':planRow=null;recipe(v);break
 case 'more':case 'less':portionChange(Math.max(.25,portions+(a==='more'?1:-1)));break
 case 'resetsteps':save(Object.fromEntries(r.steps.map((_,j)=>['step:'+selected+'.'+j,false])));D.querySelectorAll('input[type=checkbox]').forEach(x=>x.checked=false);break
 case 'updateRow':{
  const {d,index,id,qty}=planRow,items=[...plan(d)]
  if(items[index]?.id!==id||items[index]?.qty!==qty)return toast('Meal changed. Open it again.')
  items[index]={id:selected,qty:portions}
  done({['plan:'+d]:items},'Plan updated');break
 }
 case 'schedule':schedule(v,i==='use');break
 case 'zero':D.querySelectorAll('input[type=number]').forEach(x=>x.value=0);$('#chosen').textContent='0 portions';break
 case 'new':edit({id:uid(),title:'',minutes:20,slot:'Lunch',items:[['chicken',165]],steps:[],keep:''});break
 case 'edit':edit(r);break
 case 'copy':edit({...r,original:undefined,id:uid(),title:r.title+' copy'});break
 case 'ingredient':draft.items.push(['rice',100]);inputs();break
 case 'drop':draft.items.splice(+v,1);inputs();break
 case 'product':inspect(v);break
 case 'inspect':inspect(v,true);break
 case 'back':recipe(selected,portions);break
 case 'change':productForm(P[v]);break
 case 'variant':productForm({...P[v],id:uid(),retailer:undefined,listing:undefined,barcode:undefined,observed:undefined,discount:false,label:undefined,generic:P[v].generic??v,image:null,url:'',source:'Custom'});break
 case 'newproduct':fromEditor=!!$('#recipeForm');if(fromEditor)saveEditor();productForm({id:uid(),name:page==='Products'&&!itemPath(query)?query:'',url:itemPath(query)?query:''});break
 case 'marketMore':market.more();refreshMarket(true);break
 case 'retryStore':await market.load(market.id,refreshMarket);break
 case 'listing':listing(+v);break
 case 'saveListing':{
  const p=market.find(+v,P)
  if(p.id)inspect(p.id)
  else productForm({...p,id:uid()})
  break
 }
 case 'estimate':{
  const f=$('#productForm').elements,p=P[f.generic.value]
  if(!p||p.unit!==f.unit.value)return toast('Choose a matching ingredient and unit')
  let filled=false
  for(const key of Object.keys(macros))if(f[key].value===''&&p.n[key]!=null){f[key].value=p.n[key];filled=true}
  if(filled)editingProduct={...editingProduct,source:'Estimate'}
  toast(filled?'Estimates added':'No missing values to fill')
  break
 }
 case 'lookup':await lookup(query);break
 case 'load':await lookup(v);break
 case 'import':await lookup($('#productForm').elements.url.value,true);break
 case 'parse':pasteLabel();break
 case 'ideas':
  if(picking){picking.ideas=true;sort='Best fit';render();scrollTo(0,0)}
  else beginPick(day,undefined,true)
  break
 case 'ideaQty':
  picking.qty=Math.min(100,Math.max(.25,picking.qty+Number(v)))
  render();break
 case 'add':case 'swap':beginPick(v,i);break
 case 'cancelPick':endPick();break
 case 'quick':quickMeal(v,picking?.qty??1);break
 case 'pickDetail':quickMeal(v,portions);break
 case 'batchWeek':batchDays(dateAt($('#batchDays input:checked')?.value||$('#batchDays input').value,7*Number(v)));break
 case 'spanDays':selectSpan(+v);$('#quick').requestSubmit();break
 case 'focusDay':day=v;render();$('#plan-'+v).scrollIntoView({block:'nearest'});$('[data-do="focusDay '+v+'"]').focus({preventScroll:true});break
 case 'openDay':day=v;go('Plan');document.getElementById('plan-'+v)?.scrollIntoView({block:'nearest'});break
 case 'quickStep':{
  const input=$('#quick [name=qty]')
  input.value=Math.min(100,Math.max(.25,Math.round((+input.value+Number(v))*100)/100))
  batchPrice()
  break
 }
 case 'remove':reversible({['plan:'+v]:plan(v).filter((_,j)=>j!==+i)},{['plan:'+v]:plan(v)},'Meal removed');break
 case 'repeat':replaceWeek(j=>plan(dateAt(dates[j],-7)));break
 case 'starter':replaceWeek(starter);break
 case 'valueWeek':replaceWeek(valueWeek);break
 case 'budget':replaceWeek(budget);break
 case 'day':day=v;go('Diary');break
 case 'undo':undo?.();undo=null;break
 case 'logall':logPlan();break
 case 'logPlanned':logPlan(+v);break
 case 'lognew':logFood();break
 case 'logDish':logFood(v);break
 case 'logProduct':logFood(v,true);break
 case 'logrecipe':logFood(selected,false,planRow?.d||picking?.date||day,planRow||picking?portions:1);break
 case 'unlog':done({['log:'+day]:log(day).filter((_,j)=>j!==+v)},'Entry removed');break
 case 'logedit':{const x=log(day)[v];editIndex=+v;modal(x.title,`<form id="logedit">${field(x.unit,'qty',x.qty,'type="number" step=".01" min=".01" required')}<button class="primary full">Update</button></form>`);break}
 case 'copyshop':D.close();await copyText(myCart().filter(l=>l.delta).map(l=>l.delta+' × '+short(P[l.id])+' ('+amount(l,l.size)+') '+(l.url||productLink(P[l.id]))).join('\n'));break
 case 'resetshop':done(Object.fromEntries(weekly.lines.map(({p})=>['bought:'+dates[0]+'.'+p.id,0])));break
 case 'sync':await pairing();break
 case 'share':await copyText(location.origin+'/#join='+key);break
 case 'refresh':await sync();await pairing();break
 case 'local':case 'remote':resolve(v,a==='local');render();await sync();await pairing();break
 case 'export':exportData();break
 }
})
D.addEventListener('close',()=>{if(fromEditor&&!D.open)restoreEditor()})
document.addEventListener('input',e=>{
 const x=e.target
 if(x.form?.getAttribute('id')==='quick'){
  if(x.name==='days')x.form.dataset.split=''
  batchPrice()
 }
 if(x.id==='logSearch')$('#logResults').innerHTML=logResults(x.value)
 if(x.id==='search'){market.reset();query=x.value;$('#results').innerHTML=page==='Recipes'?cards():productRows();if($('#hits'))$('#hits').innerHTML=''}
 if(x.dataset.amount!=null){draft.items[+x.dataset.amount][1]=+x.value;recalc()}
 if(x.form?.getAttribute('id')==='schedule'){
  const total=[...D.querySelectorAll('input[type=number]')].reduce((s,z)=>s+Number(z.value),0)
  $('#chosen').textContent=num(total,2)+(total===1?' portion':' portions')
 }
})
document.addEventListener('change',async e=>{
 const x=e.target
 if(x.dataset.portion&&generated){
  if($('#auto').dataset.busy)return
  for(const meal of generated.days.flat())if(meal.id===x.dataset.portion)meal.qty=+x.value
  const y=D.scrollTop
  proposalView([...D.querySelectorAll('[data-lock]:checked')].map(e=>e.value))
  D.querySelector('[data-portion="'+x.dataset.portion+'"]').focus({preventScroll:true})
  D.scrollTop=y
 }
 if(x.id==='useIngredient'){picking.ingredient=x.value;$('#results').innerHTML=cards()}
 if(x.id==='retailer')return market.load(x.value,refreshMarket)
 if(x.id==='coverage'){market.filter(x.value);refreshMarket(true)}
 if(x.id==='marketOrder'){market.sort(x.value);refreshMarket(true)}
 if(x.id==='sort'){sort=x.value;$('#activeSort').textContent=sort==='Default'?'':sort;$('#results').innerHTML=cards()}
 if(x.id==='qty'&&x.validity.valid)portionChange(+x.value)
 if(x.dataset.pick!=null){draft.items[+x.dataset.pick][0]=x.value;inputs()}
 if(x.dataset.mark){save({[x.dataset.mark]:x.dataset.packs!=null?(x.checked?+x.dataset.packs:0):x.checked});if(page==='Shop'&&!D.open)render()}
 if(x.dataset.stock){if(!x.validity.valid)return x.reportValidity();done({['pantry:'+dates[0]]:{...get('pantry:'+dates[0],{}),[x.dataset.stock]:Number(x.value)}},'')}
 if(x.id==='barcodeFile'&&x.files[0])scan(x.files[0])
 if(x.id==='photo'&&x.files[0]){
  photoBusy=true
  try{
   draft.image=await scaledPhoto(x.files[0]);$('#previewPhoto').innerHTML=pic(draft);toast('Photo ready')
  }catch{toast('Choose a smaller JPEG or PNG')}finally{photoBusy=false}
 }
})
document.addEventListener('submit',e=>{
 e.preventDefault()
 const form=e.target,f=Object.fromEntries(new FormData(form))
 switch(form.getAttribute('id')){
 case 'menuForm':{
  const id=f.key||uid(),key='menu:'+id,old=get(key)
  if(f.key&&(!old||JSON.stringify(old)!==menuPreview)){menus();return toast('Menu changed. Open it again.')}
  const menu=menuSnapshot(f.title,old?old.days:dates.map(plan))
  if(!menu.name)return toast('Enter a menu name')
  if(savedMenus().some(([k,m])=>k!==id&&m.name.toLowerCase()===menu.name.toLowerCase()))return toast('Name already used')
  if(!validRecord({id:key,value:menu}))return toast('Add a meal first')
  save({[key]:menu});menus();toast('Menu saved');break
 }
 case 'filters':filters=readFilters();D.close();render();break
 case 'connect':manage('POST',f);break
 case 'settings':{
  const g={preferred:[],excluded:[],...get('prefs:generator',{})}
  for(const k of ['budget','maxMinutes','kcal','protein','minRating'])g[k]=+f[k]
  g.batchChicken=!!f.batchChicken
  sort=f.order
  done({'prefs:generator':g,'prefs:display':{order:f.order,layout:f.layout,discounts:!!f.discounts}});break
 }
 case 'auto':propose(form);break
 case 'codeForm':findCode(f.code);break
 case 'carry':{
  const k='pantry:'+dateAt(dates[0],7)
  if(confirm('Update next week’s stock?'))done({[k]:{...get(k,{}),...Object.fromEntries(Object.entries(f).map(([k,v])=>[k,+v]))}})
  break
 }
 case 'cookSetup':{
  const ids=new FormData(form).getAll('meal')
  if(!ids.length)return toast('Select a recipe')
  if(activeSession()&&!confirm('Replace your cooking session?'))return
  const batches=ids.map(i=>[i,+f['count-'+i]])
  const method=chickenIds(R,P,batches).length?f.chickenMethod:'separate'
  save({['cook:'+dates[0]]:cookSession(R,P,batches,method)});cookScreen();break
 }
 case 'chickenPrep':{
  if(JSON.stringify(activeSession())!==JSON.stringify(session))return cookScreen()
  completeChicken(session,f.cooked?+f.cooked:null)
  save({['cook:'+dates[0]]:session});cookScreen();break
 }
 case 'schedule':{
  const changes={}
  for(const d of dates){
   const old=plan(d), next=old.filter(x=>x.id!==f.id),idx=old.findIndex(x=>x.id===f.id)
   if(+f[d])next.splice(idx===-1?next.length:idx,0,{id:f.id,qty:+f[d]})
   if(JSON.stringify(old)!==JSON.stringify(next))changes['plan:'+d]=next
  }
  done(changes,'Plan updated');break
 }
 case 'quick':{
  const item={id:f.id,qty:+f.qty},changes={},previous={}
  if(!R[f.id])return toast('Recipe unavailable')
  const chosen=picking?.original?[picking.date]:new FormData(form).getAll('days')
  if(!chosen.length)return toast('Choose a day')
  for(const d of chosen){
   const old=plan(d)
   previous['plan:'+d]=old
   const items=f.replace?withoutSlot(old,R[f.id].slot):old.slice()
   if(picking?.original){
    const current=items[picking.index]
    if(current?.id!==picking.original.id||current?.qty!==picking.original.qty){
     endPick();return toast('Meal changed. Select it again.')
    }
    items[picking.index]=item
   }else{
    const existing=items.find(x=>x.id===item.id)
    if(existing&&existing.qty+item.qty<=100)items[items.indexOf(existing)]={...item,qty:Math.round((existing.qty+item.qty)*100)/100}
    else items.push(item)
   }
   if(items.length>=500)return toast('Day is full')
   changes['plan:'+d]=items
  }
  day=chosen[0]
  if(picking)endPick()
  reversible(changes,previous,chosen.length===1?'Plan updated · '+date(day,true):'Updated '+chosen.length+' days')
  break
 }
 case 'choose':{
  const food=f.item.startsWith('p:'),item={id:food?f.item.slice(2):f.item,qty:+f.qty}
  done({['log:'+f.d]:[...log(f.d),snapshot(item,food)]},'Logged for '+date(f.d,true))
  break
 }
 case 'logedit':done({['log:'+day]:log(day).map((x,i)=>i===editIndex?{...x,qty:+f.qty}:x)});break
 case 'recipeForm':{
  if(photoBusy)return toast('Finishing photo')
  if(!draft.items.length||!f.title.trim()||!f.steps.trim())return toast('Add a title, ingredients and method')
  if(initial!==JSON.stringify(R[draft.id])&&!confirm('This recipe changed on another device. Replace it?'))return
  const r={...draft,title:f.title.trim(),slot:f.slot,minutes:+f.minutes,steps:f.steps.split('\n').map(s=>s.trim()).filter(Boolean),keep:f.keep,items:sumItems(draft.items)}
  if(!validRecord({id:'recipe:'+r.id,value:r}))return toast('Check the recipe values')
  const changes={['recipe:'+r.id]:r}
  r.steps.forEach((s,i)=>changes['step:'+r.id+'.'+i]=false)
  save(changes);render();planRow=null;recipe(r.id,1);toast('Recipe saved');break
 }
 case 'productForm':{
  if(f.url&&!itemPath(f.url))return toast('Use a www.ah.nl product link')
  if(!f.name.trim())return toast('Enter a product name')
  const n={}
  for(const k of [...Object.keys(macros),...Object.keys(micro.fields)])if(f[k]!=='')n[k]=+f[k]
  const p={...editingProduct,name:f.name.trim(),price:+f.price,size:+f.size,unit:f.unit||editingProduct.unit,n,url:f.url,generic:f.generic,source:'Custom',date:dateAt()}
  if(p.name!==editingProduct.name)delete p.english
  if(editingProduct.retailer){
   if(p.url!==editingProduct.url)return toast('Use New pack to change the product link')
   p.source=editingProduct.source
   if(p.price!==editingProduct.price||p.size!==editingProduct.size||p.unit!==editingProduct.unit){p.observed='';p.discount=false;p.source=p.source==='Estimate'?'Estimate':'Custom'}
  }
  if(p.url&&Object.values(P).some(x=>x.id!==p.id&&itemPath(x.url)?.split('/')[3]===itemPath(p.url).split('/')[3]))return toast('That AH pack is already in Products')
  if(editingProduct.url&&editingProduct.url!==p.url)p.image=null
  if(!validRecord({id:'product:'+p.id,value:p}))return toast('Check the product values')
  save({['product:'+p.id]:p});render()
  if(fromEditor){draft.items.push([p.id,100]);restoreEditor()}else{D.close();if(page==='Products'&&!market.id){query='';render()}}
  toast('Product saved');break
 }
 }
})
document.addEventListener('error',e=>{if(e.target instanceof HTMLImageElement)e.target.hidden=true},true)
addEventListener('kitchen',e=>{state();if(e.detail){if($('#job')&&D.open){const y=D.scrollTop;data();reviewCart();D.scrollTop=y}if(sort==='Default')sort=preferences().order||'Default';render()}})

let session, tick, wake
const activeSession=()=>get('cook:'+dates[0])
const shareLabel=x=>x.cookedGrams==null?num(x.percent)+'%':num(x.cookedGrams)+' g'
function splitRows(chicken,raw=false){
 return join(chicken.parts,x=>`<div class="spread line chickenShare"><span>${esc(x.title)}<small>${num(x.portions,2)} ${x.portions===1?'portion':'portions'}</small></span><b>${raw?num(x.rawGrams,2)+' g':shareLabel(x)}</b></div>`)
}
function updatePrep(form){
 const checked=[...form.querySelectorAll('[name=meal]:checked')]
 const pairs=checked.map(x=>[x.value,+form.elements['count-'+x.value].value])
 const ids=chickenIds(R,P,pairs)
 const choice=$('#chickenChoice')
 choice.hidden=!ids.length
 if(!ids.length)return
 const batch=chickenSplit(R,pairs,ids)
 $('#chickenTotal').textContent=num(batch.rawGrams,2)+' g chicken · '+ids.length+' '+(ids.length===1?'dish':'dishes')
}
function chickenCard(c){
 if(!c)return ''
 const title=num(c.rawGrams,2)+' g raw chicken strips'
 if(c.done)return `<details class="base"><summary>${icon(Check,16)} ${title}${c.cooked?' → '+num(c.cooked)+' g cooked':''}</summary>${splitRows(c)}<p>${c.storage}</p></details>`
 return `<form id="chickenPrep"><h3>${title}</h3>
 <p>${c.instructions[0]}</p><p><b>${c.instructions[1]}</b></p>
 ${field('Cooked weight in g (optional)','cooked','','type="number" step="1" min="1" max="'+Math.floor(c.rawGrams)+'" inputmode="numeric"')}
 <div id="chickenSplit">${splitRows(c)}</div>
 <p>${c.storage}</p>
 <button class="primary full">${icon(Check)} Chicken cooked</button></form>`
}
document.addEventListener('input',e=>{
 const form=e.target.form
 if(form?.id==='cookSetup')updatePrep(form)
 if(form?.id==='chickenPrep'){
  const c=session.chicken
  $('#chickenSplit').innerHTML=splitRows(chickenSplit(session.recipes,session.batches,c.ids,e.target.validity.valid?+e.target.value:null))
 }
})
function kitchenSetup(id){
 const list=id?[[id,portions]]:counts
 if(!list.length)return toast('Plan your meals first')
 const prev=activeSession()
 const method=id||chickenIds(R,P,list).length<2?'separate':'pot'
 modal('Cook together',`<form id="cookSetup">${join(list,([i,q])=>`<label class="row"><input type="checkbox" name="meal" value="${i}" ${id||['Lunch','Dinner'].includes(R[i].slot)?'checked':''}><span class="tiny">${pic(R[i])}</span><b class="grow">${esc(R[i].title)}</b><input type="number" aria-label="Portions of ${esc(R[i].title)}" name="count-${i}" value="${q}" step=".01" min=".01" max="1000" required></label>`)}
 <label id="chickenChoice"><span id="chickenTotal"></span><select name="chickenMethod">
 ${join([['pot','Poach together'],['air','Air-fry in batches'],['separate','Follow individual recipes']],([key,name])=>opt(key,name,method))}</select></label>
 <button class="primary full">Start cooking</button>${prev?.batches?.length?btn('resume','Resume session','soft full'):''}</form>`)
 updatePrep($('#cookSetup'))
}
function cookScreen(){
 session=structuredClone(activeSession())
 if(!session?.batches?.length)return D.close()
 const rows=cookingBoard(session.recipes,session.batches,session.progress)
 const chicken=chickenView(session)
 const pending=chicken&&!chicken.done
 const ready=!pending&&rows.every(r=>!r.current)
 const shared=join(sharedBases(rows),([base,group])=>{
  const grams=r=>r.q*r.items.find(([k])=>k===base)[1]
  return `<details class="base" open><summary>${num(group.reduce((sum,r)=>sum+grams(r),0))} g dry ${base==='pasta'?'pasta':esc(short(P[base]))}</summary>
  <p>${base==='pasta'?'Cook to the packet instructions. Reserve some pasta water.':'Cook in the rice cooker.'} Split into batches if needed.</p>
  ${join(group,r=>`<div class="spread line">${esc(session.recipes[r.id].title)}<b>${num(grams(r))} g</b></div>`)}
  ${btn('baseDone '+base,'Mark cooked','soft full')}</details>`
 })
 modal(ready?'Ready to pack':pending?(chicken.method==='pot'?'Poach chicken':'Air-fry chicken'):'Cooking',`${chickenCard(chicken)}${shared}<div id="board">${join(rows.filter(r=>!pending||!session.chicken.ids.includes(r.id)),({id,q,steps,step,current:c,timer,active,busy})=>{
  const r=session.recipes[id],share=chicken?.parts.find(x=>x.id===id)
  return `<section class="station ${active?'active':''}"><div class="row"><span class="tiny">${pic(R[id]||{})}</span><div class="grow"><b>${esc(r.title)}</b><small>${num(q,2)} portions${share?' · '+shareLabel(share)+' cooked chicken':''}</small></div><b>${c?c.station:icon(Check)}</b></div>
  <details><summary>Ingredients</summary>${join(r.items.filter(([k])=>!share||k!=='chicken'),([key,n])=>`<div class="spread line">${esc(P[key]?short(P[key]):key)}<b>${num(n*q,2)} ${P[key]?.unit||'g'}</b></div>`)}</details>
  <progress max="${steps.length}" value="${step}"></progress>
  <div class="instruction">${esc(c?.text||r.keep)}</div>
  <div class="tools wraprow">${step?btn('previousStep '+id,icon(ChevronLeft),'round','Previous step'):''}
  ${!c?'':busy?`<small>${c.station} in use</small>`:`${active?btn('pauseStep '+id,timer?`<span data-end="${timer}"></span>`:'Release','soft'):btn('startStep '+id,icon(Clock3)+(c.minutes?'Start '+c.minutes+' min':'Start'),'soft')}
  ${btn('nextStep '+id,icon(Check)+'Done','primary')}`}</div></section>`
 })}</div>${ready&&chicken?`<p>${chicken.storage}</p>`:''}${ready?btn('finishCook','Finish','primary full'):''}`,true)
 const update=()=>D.querySelectorAll('[data-end]').forEach(x=>{
  const n=Math.max(0,Math.ceil((+x.dataset.end-Date.now())/1000))
  x.textContent=n?Math.floor(n/60)+':'+String(n%60).padStart(2,'0'):'Check now'
 })
 clearInterval(tick);update();tick=setInterval(update,500)
 if(!wake)navigator.wakeLock?.request('screen').then(lock=>{wake=lock;lock.onrelease=()=>wake=null}).catch(()=>{})
}
function cookAction(action,id){
 const current=activeSession()
 if(JSON.stringify(current)!==JSON.stringify(session))return cookScreen()
 if(session.chicken?.ids.includes(id)&&!session.chicken.done)return
 const prev=session.progress[id]||{step:0},at=prev.step
 const {minutes}=workflow(session.recipes[id])[at]||{}
 const start=action==='startStep'
 session.progress[id]={step:at+(action==='nextStep'?1:action==='previousStep'?-1:0),active:start,end:start&&minutes?Date.now()+minutes*60000:0}
 save({['cook:'+dates[0]]:session});cookScreen()
}
D.addEventListener('close',()=>{clearInterval(tick);wake?.release().catch(()=>{});scanStop()})
let generated,seed=Date.now()
function proposalView(locks){
 const meals=generated.days.flat(),t=info(combine(meals,R),stock)
 const over=t.checkout-weeklyBudget(),unused=unusedPacks(t.lines)
 const chicken=prepSummary(R,P,meals)
 const rows=[...new Set(meals.map(x=>x.id))].map(id=>{
  const r=R[id],portion=meals.find(x=>x.id===id).qty,nutrition=info(r.items)
  const days=generated.days.flatMap((list,i)=>list.some(x=>x.id===id)?[dates[i]]:[])
  const span=days.length===7?'Daily':dayName(days[0])+'–'+dayName(days.at(-1))
  return `<div class="row proposalMeal"><span class="tiny">${pic(r)}</span>
  <div class="grow"><b>${esc(r.title)}</b><small>${r.slot} · ${span}<br>${money(nutrition.cost)} / portion · ${num(nutrition.n.kcal*portion,0)} kcal · ${r.minutes} min</small></div>
  <select data-portion="${id}" aria-label="Daily portions of ${esc(r.title)}">${join([.25,.5,.75,1,1.25,1.5,2,2.5,3],q=>opt(q,num(q,2)+'×',portion))}</select>
  <label class="lock"><input type="checkbox" data-lock value="${id}" aria-label="Keep ${esc(r.title)}" ${locks.includes(id)?'checked':''}>${icon(LockOpen,17)}${icon(Lock,17)}</label></div>`
 }).join('')
 $('#auto').hidden=true
 $('#proposal').innerHTML=`<div class="spread"><b>${date(dates[0])} – ${date(dates[6])}</b>${btn('criteria',icon(SlidersHorizontal,16)+'Adjust','soft')}</div>
 <div class="spread total">Week’s packs<b>${money(t.checkout)}${over>0?' · '+money(over)+' over':' / '+money(weeklyBudget())}</b></div>
 ${chicken.parts.length>1?`<details class="prepTotal"><summary>${num(chicken.rawGrams)} g chicken · ${chicken.parts.length} dishes</summary>${splitRows(chicken,true)}</details>`:''}
 ${unused.items.length?`<details class="unused"><summary>${money(unused.total)} left in new packs</summary>${join(unused.items,x=>`<div class="spread line">${esc(short(P[x.id]))}<b>${amount(P[x.id],x.quantity)}</b></div>`)}</details>`:''}
 <small>Daily average</small>${summary(t,7)}
 ${rows}<div class="footer">${btn('reroll','Try another','soft')}${btn('acceptWeek',over>0?'Use anyway':'Use this week','primary')}</div>`
}

function suggest(){
 generated=null
 const pref=get('prefs:generator',{})
 function prefs(k,title){
  return `<details><summary>${title}</summary>${search('find-'+k,'Find ingredient')}<div class="choices">${join(Object.values(P).filter(p=>!p.generic||p.generic===p.id).sort((a,b)=>short(a).localeCompare(short(b))),p=>`<label><input type="checkbox" name="${k}" value="${p.id}" ${pref[k]?.includes(p.id)?'checked':''}>${esc(short(p))}</label>`)}</div></details>`
 }
 modal('Build a week',`<form id="auto"><div class="pair">${field('Budget (€)','budget',pref.budget??100,'type="number" min="1" max="10000" step=".01" required')}${field('Max minutes per recipe','minutes',pref.maxMinutes??60,'type="number" min="1" max="1440" required')}</div>${batchToggle(pref)}<label class="inline"><input name="useValue" type="checkbox" ${pref.useValue!==false?'checked':''}>Include budget recipes</label><label class="inline"><input name="usePacks" type="checkbox" ${pref.usePacks!==false?'checked':''}>Prioritize fewer leftovers</label>${prefs('preferred','Prefer')}${prefs('excluded','Avoid')}
 <button class="primary full">Generate</button></form><div id="proposal"></div>`)
}
async function propose(form){
 const f=new FormData(form),opts={...get('prefs:generator',{}),budget:+f.get('budget'),maxMinutes:+f.get('minutes'),batchChicken:f.has('batchChicken'),useValue:f.has('useValue'),usePacks:f.has('usePacks'),preferred:f.getAll('preferred'),excluded:f.getAll('excluded')}
 if(opts.preferred.some(x=>opts.excluded.includes(x)))return toast('A food is on both lists')
 if(form.dataset.busy)return
 save({'prefs:generator':opts})
 const button=form.querySelector('button.primary')
 button.disabled=true;button.textContent='Planning…'
 const worker=new Worker(new URL(PLANNER_FILE,location.href),{type:'module'})
 const book=opts.batchChicken?batchBook(R,P):R
 const plain=Object.fromEntries(Object.values(book).map(({id,slot,title,items,minutes,original})=>[id,{id,slot,title,items,minutes,original}]))
 const planWeek=dates[0]
 form.dataset.busy='1'
 D.querySelectorAll('#proposal button,#proposal input,#proposal select').forEach(x=>x.disabled=true)
 const previous=generated?.days?.flat().map(x=>x.id)||[]
 const locks=[...D.querySelectorAll('[data-lock]:checked')].map(e=>e.value)
 const lockedPortions=Object.fromEntries(locks.map(id=>[id,generated.days.flat().find(x=>x.id===id).qty]))
 try{
  const proposal=await new Promise((ok,fail)=>{
   worker.onmessage=e=>ok(e.data);worker.onerror=fail
   worker.postMessage({...opts,ratings:Object.fromEntries(entries('rating')),locks,lockedPortions,previous,recipes:plain,products:P,stock,favorites:entries('heart').filter(([,v])=>v).map(([id])=>id),seed:++seed})
  })
  if(!form.isConnected||dates[0]!==planWeek)return
  const dest=$('#proposal')
  if(!proposal){
   if(generated)toast('No other match. Unlock a meal to try again.')
   else dest.innerHTML=opts.batchChicken?'<p>No matching chicken week. Check exclusions, ratings and prep time.</p>':opts.maxMinutes<15?btn('tryTime','Try 15 minutes','soft full'):'<p>No match. Try more time or fewer exclusions.</p>'
   return
  }
  generated=proposal
  proposalView(locks)
  D.scrollTop=0
 }catch{toast('Could not generate this week')}
 finally{
  delete form.dataset.busy;worker.terminate();button.disabled=false;button.textContent='Generate'
  if(form.isConnected)D.querySelectorAll('#proposal button,#proposal input,#proposal select').forEach(x=>x.disabled=false)
 }
}


let controls,scanId=0
function scanStop(){scanId++;controls?.stop();controls=null;$('#camera')?.srcObject?.getTracks().forEach(t=>t.stop())}
function scanForm(){
 modal('Scan barcode',`<form id="codeForm"><div class="tools">${field('EAN or UPC','code','','inputmode="numeric" pattern="[0-9]{8}|[0-9]{12,14}" required maxlength="14"')}<button class="primary">Find</button></div>
 <video id="camera" hidden autoplay playsinline muted></video><div class="tools">${btn('camera',icon(Camera)+'Camera','soft')}<label class="upload">Choose image<input id="barcodeFile" type="file" accept="image/*"></label></div>
 ${link('https://world.openfoodfacts.org/','Open Food Facts')} · ODbL</form>`)
}
async function scan(file){
 scanStop()
 const id=scanId,video=$('#camera')
 try{
  const lib=await import(new URL(SCAN_FILE,location.href).href)
  if(id!==scanId||!video?.isConnected)return
  if(file)return findCode(await lib.fromImage(file),id)
  video.hidden=false
  const camera=await lib.start(video,code=>findCode(code,id))
  if(scanId!==id||!video.isConnected)camera.stop()
  else controls=camera
 }catch{if(scanId===id){video.hidden=true;toast(file?'Barcode unreadable':'Camera unavailable. Enter the code.')} }
}
async function findCode(code,id=scanId){
 if(id!==scanId)return
 if(!/^(\d{8}|\d{12,14})$/.test(code))return toast('Check the barcode')
 scanStop()
 const current=scanId
 const form=$('#codeForm')
 form.elements.code.value=code
 const existing=Object.values(P).find(p=>p.barcode===code)
 if(existing)return inspect(existing.id)
 let result={}
 try{
  const res=await fetch('/api/barcode?code='+code,{headers:auth(),signal:deadline(9000)})
  if(res.ok)result=await res.json()
 }catch{}
 if(scanId!==current||!form.isConnected)return
 productForm({...result,id:uid(),barcode:code})
 toast(result.name?'Check the label and enter the pack price':'No match. Enter the label details.')
}
async function scaledPhoto(file){
 const bm=await createImageBitmap(file),c=document.createElement('canvas'),s=Math.min(1,900/Math.max(bm.width,bm.height))
 c.width=bm.width*s;c.height=bm.height*s;c.getContext('2d').drawImage(bm,0,0,c.width,c.height);bm.close()
 for(const q of [.8,.65,.5]){
  const image=c.toDataURL('image/jpeg',q)
  if(image.length<500000)return image
 }
 throw Error('Image too large')
}
const sku=p=>itemPath(p.url)?.split('/')[3]
function basket(){
 const cart=get('feed:ah')?.cart||[]
 modal('AH basket',`<div class="spread total">${esc(get('feed:ah')?.cartDate||'')} ${link('https://www.ah.nl/mijnlijst','Open AH')}</div>
 ${join(cart,x=>{
  const p=Object.values(P).find(p=>sku(p)===x.sku)
  const needed=weekly.lines.find(l=>l.p.id===p?.id)?.packs||0
  return `<div class="row">${thumb(x)}<button class="grow name" data-do="${p?'product '+p.id:'addCart '+x.sku}">${esc(short(p||x))}<small>${x.quantity} × ${x.price==null?'—':money(x.price)}${needed?' · '+needed+' planned':''}</small></button>${p?icon(ChevronRight):btn('addCart '+x.sku,icon(Plus),'round','Add product')}</div>`
 })||'<p>No basket synced on this device.</p>'}`)
}
function carry(){
 const next=dateAt(dates[0],7)
 modal('Next week’s stock',`<form id="carry">${join(weekly.lines,({p,left})=>`<label class="row"><span class="grow">${esc(short(p))} (${p.unit})</span><input type="number" min="0" max="1000000" step="any" name="${p.id}" required value="${left}"></label>`)}<button class="primary full">Use for ${date(next)}</button></form>`)
}
function compare(){
 const offers=[]
 const lines=weekly.lines
 for(const l of lines){
  const k=l.p.generic||l.p.id
  if(!['chicken','broccoli','rice','edamame'].includes(k)||!l.packs)continue
  const available=Object.values(P).filter(p=>!wholeThighs(p)&&(p.generic||p.id)===k&&p.unit===l.p.unit&&(!lines.some(z=>z.p.id===p.id)||p.id===l.p.id))
  const options=cheapest(available,l.q-l.have)
  if(options&&options.cost<Math.round(l.packs*l.p.price*100)/100)offers.push({l,...options})
 }
 modal('Pack options',join(offers,({l,cost,picks})=>`<h3>${esc(short(l.p))}</h3>
 <div class="spread line">${l.packs} × ${amount(l.p,l.p.size)}<s>${money(l.packs*l.p.price)}</s></div>${join(picks,([p,n])=>`<div class="row"><div class="grow">${n} × ${amount(p,p.size)}<small>${esc(short(p))}</small></div>${money(n*p.price)} ${ah(p,'')}</div>`)}
 <div class="spread total">${money(cost)}<b>Save ${money(l.packs*l.p.price-cost)}</b></div>`)||'<p>No cheaper pack combination found.</p>')
}


$('#preferences').innerHTML=icon(Settings2,21)
sort=preferences().order||'Default'
const restore=sessionStorage.getItem('mise-return')
if(restore){
 sessionStorage.removeItem('mise-return')
 let view
 try{view=JSON.parse(restore)}catch{}
 if(view&&Object.hasOwn(icons,view.page)&&/^\d{4}-\d{2}-\d{2}$/.test(view.day)){page=view.page;day=view.day}
}
render()
await sync()
if(!get('start:week')&&status==='Synced'){
 const start=monday(dateAt())
 const initialPlans=week(start).map((d,i)=>['plan:'+d,budget(i)]).filter(([id])=>get(id)===undefined)
 save({'start:week':start,...Object.fromEntries(initialPlans)})
 render()
}
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{})

function batches(){
 const group=slot=>counts.filter(([id])=>R[id].slot===slot)
 modal('Batch prep',`<div class="spread total">${date(dates[0])} – ${date(dates[6])}<b>${money(weekly.cost)}</b></div>
 <p>Raw meat and fish, dry rice and pasta, cooked udon, drained beans. Cook in a single layer. Freeze later portions promptly.</p>
 ${join(['Lunch','Dinner','Breakfast','Snack'],slot=>group(slot).length?`<h3>${slot}</h3>${join(group(slot),([id,q])=>`<div class="row"><button data-do="recipe ${id}" class="grow"><span class="tiny">${pic(R[id])}</span><span>${esc(R[id].title)}<small>${num(q,2)} portions · ${money(info(R[id].items).cost*q)}</small></span></button>${btn('schedule '+id,icon(Pencil),'round','Change portions')}</div>`)}`:'')}
 <h3>Planned daily average</h3>${summary(weekly,7)}
 <details><summary>Weekly totals</summary>${summary(weekly)}${details(weekly,true)}</details>`)
}
function photoPrompt(){
 const f=$('#recipeForm').elements
 const items=draft.items.map(([id])=>short(P[id])).join(', ')
 return ('Create a realistic square food photograph of '+f.title.value+'. Show only these ingredients as prepared: '+items+'. '+f.steps.value+' Center the dish in a ceramic bowl or plate, natural window light, slight overhead angle, neutral stone counter, no packaging, no lettering.')
}
function readClipboardHTML(event){
 if(event.target.id!=='paste')return
 const html=event.clipboardData?.getData('text/html')
 if(!html)return
 const img=html.match(/https:\/\/static\.ah\.nl\/dam\/product\/[A-Za-z0-9_?=;&.%/-]+/i)?.[0]
 if(img)editingProduct={...editingProduct,image:img.replaceAll('&amp;','&')}
 const product=html.match(/https:\/\/www\.ah\.nl\/producten\/product\/wi\d+\/[a-z0-9-]+/i)?.[0]
 if(product&&!$('#productForm').elements.url.value)$('#productForm').elements.url.value=product
}
document.addEventListener('paste',readClipboardHTML)
