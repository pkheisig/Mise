import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
const root='https://mise-kitchen.pkheisig.workers.dev'
for(const file of readdirSync('dist').filter(f=>/\.js$|\.css$|^index\.html$|webmanifest$/.test(f))){
 const res=await fetch(root+'/'+(file==='index.html'?'':file))
 assert.equal(res.status,200)
 assert.ok(readFileSync('dist/'+file).equals(Buffer.from(await res.arrayBuffer())),file)
 console.log('Matches',file)
}
for(const file of ['android/latest.json','android/mise.apk',...readdirSync('dist/catalog').filter(f=>/^(de-rewe|nl-jumbo)-/.test(f)).map(f=>'catalog/'+f)]){
 const response=await fetch(root+'/'+file,{cache:'no-store'})
 assert.equal(response.status,200)
 if(file.endsWith('.apk'))assert.match(response.headers.get('Content-Type'),/android.package-archive/)
 assert.ok(readFileSync('dist/'+file).equals(Buffer.from(await response.arrayBuffer())),file)
 console.log('Matches',file)
}
const auth=()=>({Authorization:'Bearer '+randomBytes(32).toString('hex')})
const call=(headers,updates=[],since=0)=>fetch(root+'/api/sync',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({since,updates})})
const a=auth(),b=auth()
assert.equal((await call({})).status,403)
assert.equal((await call({...a,origin:'https://example.com'})).status,403)
assert.equal((await call(a,[{id:'stock:rice',rev:0,value:-1}])).status,400)
const first=await (await call(a,[{id:'stock:rice',rev:0,value:100}])).json()
assert.equal(first.rev,1)
assert.equal((await (await call(b)).json()).rev,0)
const race=await (await call(a,[{id:'stock:rice',rev:0,value:80},{id:'stock:pepper',rev:0,value:30}])).json()
assert.deepEqual(race.conflicts,['stock:rice'])
assert.equal(race.rev,2)
assert.equal(race.rows[0].value,100)
assert.equal(race.rows[1].value,30)
console.log('Sync access, isolation, conflict detection and independent updates OK')

const quiet=await fetch(root+'/api/sync?since=2',{headers:a})
assert.equal(quiet.status,204)
assert.equal((await quiet.arrayBuffer()).byteLength,0)
const batch=Array.from({length:180},(_,i)=>({id:'stock:item'+i,rev:0,value:i}))
const compact=async (since,updates)=>fetch(root+'/api/sync',{method:'POST',headers:{...a,'Content-Type':'application/json'},body:JSON.stringify({since,updates,compact:true})})
const saved=await compact(2,batch)
assert.equal(saved.status,200)
const result=await saved.json()
assert.equal(Object.keys(result.applied).length,180)
assert.equal(result.rows.length,0)
const item={id:'photo',title:'Test',slot:'Lunch',minutes:15,keep:'',steps:['Cook.'],items:[['rice',100]],image:'data:image/jpeg;base64,'+'A'.repeat(400000)}
const photo=await compact(result.rev,[{id:'recipe:photo',rev:0,value:item}])
assert.equal(photo.status,200)
const body=await photo.text()
assert.equal(JSON.parse(body).applied['recipe:photo'],183)
assert(body.length<100)
console.log('Unchanged poll 204, 180-row save, compact photo response',body.length,'bytes')
