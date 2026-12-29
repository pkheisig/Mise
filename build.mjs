import {homedir} from 'node:os'
import {existsSync} from 'node:fs'
import {build} from 'esbuild'
import {cpSync,writeFileSync,readFileSync,readdirSync,renameSync,rmSync} from 'node:fs'
import {createHash} from 'node:crypto'
rmSync('dist',{recursive:true,force:true})
cpSync('public','dist',{recursive:true,filter:f=>!f.endsWith('.json')})
cpSync('node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2','dist/dm.woff2')
cpSync('node_modules/@fontsource-variable/dm-sans/LICENSE','dist/font-license.txt')
const define={}
for(const [id,file] of [['PLANNER_FILE','planner-worker'],['SCAN_FILE','scanner']]){
 const result=await build({entryPoints:[file+'.js'],entryNames:'[name]-[hash]',outdir:'dist',metafile:true,minify:true,format:'esm',target:'es2022',bundle:true})
 define[id]=JSON.stringify(Object.keys(result.metafile.outputs).find(p=>p.endsWith('.js')).slice(4))
}
await build({define,entryPoints:['app.js'],outfile:'dist/app.js',minify:true,format:'esm',target:'es2022',bundle:true})
let html=readFileSync('dist/index.html','utf8')
for(const [name,ext] of [['app','js'],['style','css']]){
 const file=name+'.'+ext
 const hash=createHash('sha256').update(readFileSync('dist/'+file)).digest('hex').slice(0,12)
 const path=name+'-'+hash+'.'+ext
 renameSync('dist/'+file,'dist/'+path)
 html=html.replace('/'+file,'/'+path)
}
writeFileSync('dist/index.html',html)
const assets=readdirSync('dist',{recursive:true,withFileTypes:true}).filter(x=>x.isFile()&&!['sw.js','index.html','_headers','.DS_Store'].includes(x.name)).map(x=>x.parentPath.slice(4)+'/'+x.name)
const hash=createHash('sha256').update(readFileSync('sw.js'))
for(const a of ['/index.html',...assets])hash.update(readFileSync('dist'+a))
const version='mise-'+hash.digest('hex').slice(0,12)
writeFileSync('dist/sw.js','const version='+JSON.stringify(version)+',assets='+JSON.stringify(['/',...assets])+';\n'+readFileSync('sw.js','utf8'))
console.log(version,assets.length)
// Retailer snapshots are fetched individually and kept out of the installation cache.
const stores=JSON.parse(readFileSync('catalog/stores.json'))
for(const [id,{hash}] of Object.entries(stores)){
 const path='catalog/data/'+id+'.json'
 if(createHash('sha256').update(readFileSync(path)).digest('hex').slice(0,12)!==hash)throw Error('Snapshot mismatch: '+id)
 cpSync(path,'dist/catalog/'+id+'-'+hash+'.json')
}
cpSync('catalog/sources.txt','dist/catalog/sources.txt')

// The fresh entry is intentionally outside the offline asset list.
writeFileSync('dist/open.html',html)

// Keep signed binaries and signing credentials outside the web bundle and Git.
const release=process.env.MISE_APK_OUT||homedir()+'/.local/share/mise/android'
if(existsSync(release+'/latest.json')){
 const metadata=JSON.parse(readFileSync(release+'/latest.json'))
 const apk=readFileSync(release+'/mise.apk')
 if(metadata.versionCode!==Number(readFileSync('android/version'))||
   metadata.sha256!==createHash('sha256').update(apk).digest('hex'))throw Error('Rebuild the signed Android release')
 cpSync(release+'/mise.apk','dist/android/mise.apk')
 const app=html.match(/src="(\/app-[a-f0-9]+\.js)"/)[1]
 writeFileSync('dist/android/latest.json',JSON.stringify({...metadata,app})+'\n')
}else if(process.argv.includes('--release'))throw Error('Run android/build.sh before publishing')
