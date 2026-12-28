#!/usr/bin/env python3
"""Read the signed-in AH page using the owner's browse extension."""
import datetime, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path

BROWSE = str(Path.home() / '.local/bin/browse')
ROOT = Path(__file__).resolve().parent.parent
OUT = Path.home() / '.config/mise/ah.json'
SKU = re.compile(r'/producten/product/(wi\d+)(?:/|$)')

def call(*args):
    p = subprocess.run([BROWSE, *map(str, args)], capture_output=True, text=True, timeout=45)
    if p.returncode:
        raise RuntimeError('browser command failed')
    try: return json.loads(p.stdout)
    except ValueError: raise RuntimeError('invalid browser response')

def price(text):
    if not isinstance(text, str): return None
    m = re.fullmatch(r'(?<!\d)(\d{1,2})\s*[.,]\s*(\d{2})(?!\d)', text.strip().strip('€').strip())
    return round(int(m[1]) + int(m[2])/100, 2) if m else None

def previous():
    if not OUT.exists(): return {'date': '', 'prices': {}, 'cart': [], 'cartDate': ''}
    data = json.loads(OUT.read_text())
    if not isinstance(data, dict) or not isinstance(data.get('prices'), dict) or not isinstance(data.get('cart'), list):
        raise RuntimeError('existing output has invalid schema; left unchanged')
    return {k: data.get(k, default) for k, default in [('date',''),('priceDates',{}),('prices',{}),('cart',[]),('cartDate',''),('cartWeek','')]}

def set_cart(data, cart, today, week=None):
    def quantities(rows):
        return {r['sku']: r['quantity'] for r in rows}
    if not cart or quantities(data.get('cart', [])) != quantities(cart):
        data.pop('cartWeek', None)
    if week and cart:
        data['cartWeek'] = week
    data.update(cart=cart, cartDate=today)

def write(data):
    OUT.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, path = tempfile.mkstemp(prefix='.ah-', dir=OUT.parent)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, 'w') as f:
            json.dump(data, f, ensure_ascii=False, indent=2); f.write('\n'); f.flush(); os.fsync(f.fileno())
        os.replace(path, OUT)
    finally:
        if os.path.exists(path): os.unlink(path)

CART_JS = r'''(() => ({url:location.href, guest:[...document.querySelectorAll('button,a,[role="button"]')].some(e=>e.getClientRects().length && /^(?:inloggen|log in|sign in)$/i.test((e.innerText||e.getAttribute('aria-label')||'').trim())), empty:/^\s*(?:je|jouw|uw) winkelmandje is (?:nog )?leeg[.!]?\s*$/im.test(document.querySelector('main')?.innerText||''), title:document.querySelector('main')?.innerText.slice(0,200), items:[...document.querySelectorAll('[data-testid="myl-lane-product"]')].map(e=>{let a=e.querySelector('a[href*="/producten/product/wi"]'), p=e.querySelector('[id^="current-price-"]'), q=e.querySelector('input[data-testid="quantity-stepper-quantity-input"]'); return {url:a?.href, name:e.querySelector('[data-testid="product-card-text-container"] p')?.textContent?.trim(), quantity:q?.value, price:p?.textContent, image:e.querySelector('img')?.src}})}))()'''
PRICE_JS = r'''(() => ({url:location.href, title:document.querySelector('h1')?.textContent?.trim(), price:document.querySelector('[data-testid="pdp-hero-price"]')?.textContent}))()'''

def parse_cart(raw):
    if not isinstance(raw,dict) or raw.get('guest') is True or not str(raw.get('title','')).startswith('Winkelmandje'): raise ValueError('basket unavailable or sign-in required')
    rows = raw.get('items')
    # No cards alone is ambiguous during hydration. Require AH's explicit empty state.
    if rows == [] and raw.get('empty') is True and raw.get('url','').rstrip('/') == 'https://www.ah.nl/mijnlijst':
        return []
    if not isinstance(rows,list) or not rows: raise ValueError('basket empty or not fully loaded')
    result=[]; seen=set()
    for row in rows:
        url=row.get('url') or ''; match=SKU.search(url); name=row.get('name'); qty=str(row.get('quantity') or '')
        if not match or not name or not qty.isdigit() or not 1 <= int(qty) <= 99 or match[1] in seen: raise ValueError('basket layout incomplete')
        seen.add(match[1]); item={'sku':match[1], 'name':name, 'url':url, 'quantity':int(qty), 'price':price(row.get('price'))}
        if (row.get('image') or '').startswith('https://static.ah.nl/'): item['image']=row['image']
        result.append(item)
    return result

def main():
    data=previous(); data.setdefault('priceDates',{}); today=datetime.date.today().isoformat(); urls={}
    for name in ('products.json','alternatives.json'):
        for item in json.loads((ROOT/'public'/name).read_text()):
            url=item.get('url',''); m=SKU.search(url)
            if m and url.startswith('https://www.ah.nl/producten/product/'): urls[m[1]]=url
    if not urls: raise RuntimeError('no AH product URLs found')
    data['prices']={k:v for k,v in data['prices'].items() if 0<v<100}
    status=call('status','--json')
    if status.get('connected') is not True: raise RuntimeError('browse extension is not connected')
    tab=None; failures=0; cart_ok=False; refreshed=0
    try:
        nav=call('navigate','https://www.ah.nl/mijnlijst'); tab=nav['tab']
        time.sleep(2)
        try:
            cart=parse_cart(call('eval',tab,CART_JS))
            set_cart(data, cart, today); cart_ok=True
            for row in cart:
                if row['sku'] in urls and row['price'] is not None:
                    data['prices'][row['sku']]=row['price']; data['priceDates'][row['sku']]=today; refreshed+=1
            write(data)
        except (ValueError,RuntimeError):
            print('Basket unavailable or incomplete; previous basket retained.', file=sys.stderr)
        basket_skus={row['sku'] for row in data['cart']} if cart_ok else set()
        # Parse structured offers only. DOM text can join the promotional and regular prices.
        targets=[(k,v) for k,v in urls.items() if not (k in basket_skus and data['priceDates'].get(k)==today)]
        for offset in range(0,len(targets),3):
            batch=targets[offset:offset+3]
            js="""(async()=>{let out={};for(const [id,url] of TARGETS){
              try{
                let r=await fetch(url,{signal:AbortSignal.timeout(9000)})
                if(!r.ok||!r.url.includes('/'+id+'/'))continue
                let d=new DOMParser().parseFromString(await r.text(),'text/html')
                for(let e of d.querySelectorAll('script[type="application/ld+json"]')){
                  let x=JSON.parse(e.textContent)
                  if(x['@type']==='Product'&&x.offers?.priceCurrency==='EUR')out[id]=Number(x.offers.price)
                }
              }catch{}
              await new Promise(resolve=>setTimeout(resolve,750))
            }return out})()""".replace('TARGETS',json.dumps(batch))
            found=call('eval',tab,js) or {}
            for sku,url in batch:
                v=found.get(sku)
                if type(v) in (float,int) and 0<v<100:
                    data['prices'][sku]=round(v,2); data['priceDates'][sku]=today; refreshed+=1; failures=0
                else: failures+=1
            if failures>=3: break
            write(data)
        if refreshed == len(urls): data['date']=today
        write(data)
        print(f'Basket: {len(data["cart"])} items ({"updated" if cart_ok else "retained"}); prices refreshed: {refreshed}/{len(urls)}.')
        return 0 if cart_ok and refreshed==len(urls) else 1
    finally:
        if tab is not None:
            try: call('tabs','close','--tab',tab)
            except Exception: print('Could not close the bridge tab.',file=sys.stderr)

if __name__ == '__main__':
    try: sys.exit(main())
    except (OSError,ValueError,RuntimeError,subprocess.TimeoutExpired,KeyError) as e:
        print('AH import failed: '+str(e),file=sys.stderr); sys.exit(1)
