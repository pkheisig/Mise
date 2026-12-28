"""Private stdio adapter and single-claim Mac basket task."""
import os,sys,json,base64,subprocess
from pathlib import Path
from http.client import HTTPSConnection
HOME=Path.home()
CONFIG=HOME/'.config/mise'
def post(path, body,scope):
    token=(CONFIG/(scope+'.token')).read_text().strip()
    conn=HTTPSConnection('mise-kitchen.pkheisig.workers.dev',timeout=40)
    try:
        conn.request('POST',path,json.dumps(body).encode(),{'Authorization':'Bearer '+token,'Content-Type':'application/json','Accept':'application/json, text/event-stream'})
        response=conn.getresponse()
        if response.status not in (200,202):raise RuntimeError('Connection failed')
        raw=response.read()
        return json.loads(raw) if raw else None
    finally:conn.close()

def claim():
    from cart import transfer
    job=post('/api/claim',{'action':'claim'},'bridge')
    if not job.get('items'):return
    result=transfer(job['items'],confirmed=True)
    count=sum(x.get('added',0) for x in result['added']+result['failed'])
    failed=result['failed']
    try:
        from ah_import import call,CART_JS,parse_cart,previous,write,set_cart
        from sync_ah import publish
        import datetime,time
        tab=call('navigate','https://www.ah.nl/mijnlijst')['tab']
        try:
            time.sleep(4)
            cart=parse_cart(call('eval',tab,CART_JS))
            data=previous()
            set_cart(data, cart, datetime.date.today().isoformat(), job.get('week'))
            write(data)
        finally:call('tabs','close','--tab',tab)
        publish(transfer=True)
    except Exception:failed=True
    post('/api/claim',{'id':job['id'],'added':count,'failed':bool(failed)},'bridge')

def image_data(path):
    img=Path(path).resolve(strict=True)
    if not img.is_relative_to((HOME/'.codex/generated_images').resolve()) or not img.is_file() or img.suffix.lower() not in ('.png','.jpg','.jpeg','.webp'):raise ValueError()
    import tempfile
    with tempfile.TemporaryDirectory(dir=CONFIG) as d:
        target=Path(d)/'recipe.jpg'
        for size,quality in [(850,78),(700,68),(512,55),(320,48)]:
            subprocess.run(['/usr/bin/sips','-Z',str(size),'-s','format','jpeg','-s','formatOptions',str(quality),str(img),'--out',str(target)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
            data='data:image/jpeg;base64,'+base64.b64encode(target.read_bytes()).decode()
            if len(data)<500000:return data
        raise ValueError('Photo exceeds sync limit')

def stdio():
    for line in sys.stdin:
        req={}
        try:
            req=json.loads(line)
            params=req.get('params') or {}
            if req.get('method')=='tools/call' and params.get('name')=='attach_generated_photo':
                args=params['arguments']
                args['image']=image_data(args.pop('path'))
                params['name']='set_recipe_photo'
            result=post('/mcp',req,'write')
            if req.get('method')=='tools/list' and 'result' in result:
                tools=result['result']['tools']
                original=next((x for x in tools if x['name']=='set_recipe_photo'),None)
                if original:
                    tool=json.loads(json.dumps(original))
                    tool.update(name='attach_generated_photo',description='Attach a generated photo from an absolute path in ~/.codex/generated_images. Preview by default, set apply=true to save.')
                    schema=tool['inputSchema']
                    schema['properties']['path']=schema['properties'].pop('image')
                    schema['required']=['path' if k=='image' else k for k in schema['required']]
                    tools.append(tool)
        except Exception:
            result={'jsonrpc':'2.0','id':req.get('id') if isinstance(req,dict) else None,'error':{'code':-32603,'message':'Mise connection or local image unavailable'}}
        if result is not None:print(json.dumps(result),flush=True)
if __name__=='__main__':
    if '--claim' in sys.argv:claim()
    else:stdio()
