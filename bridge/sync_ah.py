#!/usr/bin/env python3
"""Publish only the signed-in AH snapshot into the owner's Mac Chrome kitchen."""
import json, os, sys, time, subprocess
from pathlib import Path
from ah_import import call, OUT, write
ROOT='https://mise-kitchen.pkheisig.workers.dev'
def publish(pin=False, transfer=False):
    if not call('status','--json').get('connected'):raise RuntimeError('Chrome offline')
    data=json.loads(OUT.read_text())
    if not data['cartDate']:raise RuntimeError('No verified basket')
    if any(not (0<p<100) for p in data['prices'].values()):raise RuntimeError('Invalid pack price')
    tab=call('navigate',ROOT+'/')['tab']
    try:
        # Keep the pairing key inside the app. No cookies or login state leave Chrome.
        time.sleep(2)
        marker=OUT.with_name('kitchen.sha256')
        if not marker.exists() and not pin: raise RuntimeError('No paired kitchen')
        digest=call('eval',tab,"""(async()=>{
          if(location.origin!=='https://mise-kitchen.pkheisig.workers.dev')return null
          const k=localStorage.getItem('kitchen')
          if(!/^[a-f0-9]{64}$/.test(k))return null
          return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(k))),n=>n.toString(16).padStart(2,'0')).join('')
        })()""")
        if not isinstance(digest,str) or len(digest)!=64: raise RuntimeError('Missing kitchen')
        if not marker.exists():
            with open(os.open(marker,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as f:f.write(digest)
        if marker.read_text().strip()!=digest:raise RuntimeError('Different kitchen')
        script="""(async()=>{
          if(location.origin!=='https://mise-kitchen.pkheisig.workers.dev')return false
          const key=localStorage.getItem('kitchen')
          if(!key||!document.querySelector('nav [data-go]'))return false
          const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
          if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!=='EXPECTED_HASH')return false
          const api=async(since,updates)=>{
            const r=await fetch('/api/sync',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({since,updates,compact:true})})
            if(!r.ok)throw Error('Sync unavailable')
            return r.status===204?{rows:[],rev:since}:r.json()
          }
          const stamp='ah-feed-revision:'+key
          const last=Number(localStorage.getItem(stamp)||0)
          const value=SNAPSHOT
          const r=await api(last,[{id:'feed:ah',rev:last,value}])
          if(r.conflicts?.length){
            const x=r.rows.find(x=>x.id==='feed:ah')
            if(!x||x.value.cartDate>value.cartDate)return false
            if(!TRANSFER){
              const latest=x.value
              const quantities=new Map(value.cart.map(line=>[line.sku,line.quantity]))
              const same=latest.cart.length&&latest.cart.every(line=>quantities.get(line.sku)===line.quantity)
              if(latest.cartWeek&&same)value.cartWeek=latest.cartWeek
              else delete value.cartWeek
            }
            const again=await api(r.rev,[{id:'feed:ah',rev:x.rev,value}])
            if(!again.applied?.['feed:ah'])return false
            localStorage.setItem(stamp,again.applied['feed:ah'])
          }else if(r.applied?.['feed:ah'])localStorage.setItem(stamp,r.applied['feed:ah'])
          else return false
          return {ok:true,week:value.cartWeek||''}
        })()""".replace('EXPECTED_HASH',digest).replace('TRANSFER',json.dumps(transfer)).replace('SNAPSHOT',json.dumps(data,ensure_ascii=True))
        result=call('eval',tab,script)
        if not isinstance(result,dict) or result.get('ok') is not True:raise RuntimeError('Sync unavailable')
        if result.get('week','')!=data.get('cartWeek','') and json.loads(OUT.read_text())==data:
            data['cartWeek']=result.get('week','')
            write(data)
    finally:
        call('tabs','close','--tab',tab)
    print('Mise snapshot synced.')
if __name__=='__main__':
    try:
        if '--publish' not in sys.argv:
            subprocess.run([sys.executable,str(Path(__file__).with_name('ah_import.py'))],timeout=300)
        publish('--pin' in sys.argv)
    except Exception as e:
        print('Mise refresh incomplete:', type(e).__name__,file=sys.stderr)
        sys.exit(1)
