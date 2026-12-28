"""Install separate revocable MCP and transfer grants, bound to the existing Chrome kitchen."""
import os,re,json,time
from ah_import import call,OUT
from sync_ah import ROOT
def pair(tab,scope,name):
    marker=OUT.with_name('kitchen.sha256').read_text().strip()
    if not re.fullmatch('[a-f0-9]{64}',marker):raise RuntimeError('No paired kitchen')
    script="""(async()=>{
      if(location.origin!=='https://mise-kitchen.pkheisig.workers.dev')return null
      const k=localStorage.getItem('kitchen')
      if(!k)return null
      const d=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(k)))
      if(Array.from(d,n=>n.toString(16).padStart(2,'0')).join('')!=='EXPECTED_HASH')return null
      const r=await fetch('/api/connections',{method:'POST',headers:{Authorization:'Bearer '+k,'Content-Type':'application/json'},body:JSON.stringify(REQUEST)})
      return r.ok?(await r.json()).token:null
    })()""".replace('EXPECTED_HASH',marker).replace('REQUEST',json.dumps({'name':name,'scope':scope}))
    path=OUT.with_name(scope+'.token')
    if path.exists():return
    token=call('eval',tab,script)
    if not isinstance(token,str) or not re.fullmatch(r'[0-9a-f]{64}\.[0-9a-f]{64}',token):raise RuntimeError('Unable to connect')
    with open(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as f:f.write(token)
if __name__=='__main__':
    if not call('status','--json').get('connected'):raise RuntimeError('Chrome offline')
    tab=call('navigate',ROOT+'/')['tab']
    try:
        time.sleep(3)
        pair(tab,'write','T3 Code')
        pair(tab,'bridge','AH on Mac')
        print('Paired')
    finally:call('tabs','close','--tab',tab)
