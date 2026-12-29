from playwright.sync_api import sync_playwright
from pathlib import Path
import os,json
root=os.getenv('MISE_URL','https://mise-kitchen.pkheisig.workers.dev/')
runtime=Path.home()/'.codex/runtime/mise-dev'
runtime.mkdir(parents=True,exist_ok=True)
def main(browser):
 c=browser.new_context(viewport={'width':390,'height':844})
 p=c.new_page();p.set_default_timeout(7000)
 errors=[]
 def status(r):
  if r.status>=400 and r.url.startswith(root):
   print("HTTP",r.status,r.url.split("/")[-1])
   errors.append(r.status)
 p.on('pageerror',lambda e:(errors.append(str(e)),print('Error',e)))
 p.on('response',status)
 p.goto(root)
 def tap(a):p.locator('[data-do="'+a+'"]').first.click()
 def go(s):p.locator('nav [data-go="'+s+'"]').click()
 def shot(name):
  p.wait_for_timeout(250)
  p.screenshot(path=runtime/(name+'.png'))
  assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
  assert p.locator('dialog').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
 go('Products')
 assert 'AH label' not in p.locator('#results').inner_text()
 shot('products')
 tap('scan')
 shot('scan')
 # Render a known EAN-13 in the test browser and run the real image decoder.
 import base64
 barcode=p.evaluate('''() => {
 const L=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011']
 const R=L.map(x=>[...x].map(n=>n==='1'?'0':'1').join(''))
 const G=R.map(x=>[...x].reverse().join(''))
 const bits='101'+[L,L,G,G,G,L].map((set,i)=>set['017620'[i]]).join('')+'01010'+[...'422003'].map(n=>R[n]).join('')+'101'
 const c=document.createElement('canvas');c.width=520;c.height=200
 const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,520,200);g.fillStyle='black'
 ;[...bits].forEach((bit,i)=>{if(bit==='1')g.fillRect(70+i*4,10,4,180)})
 return c.toDataURL().split(',')[1]
 }''')
 p.locator('#barcodeFile').set_input_files({'name':'barcode.png','mimeType':'image/png','buffer':base64.b64decode(barcode)})
 p.locator('#productForm').wait_for(timeout=12000)
 print('Barcode',p.locator('[name=name]').input_value())
 assert p.locator('a[href$="/3017620422003"]').count()==1
 tap('close')
 go('Plan')
 shot('plan')
 tap('generate')
 p.locator('#auto button.primary').click()
 p.locator('[data-do=acceptWeek]').wait_for()
 shot('generated')
 print(p.locator('#proposal').inner_text()[:250])
 first=p.locator('[data-lock]').first
 first.check(force=True)
 keep=first.input_value()
 before=p.locator('[data-lock]').evaluate_all('a=>a.map(x=>x.value).sort().join()')
 tap('reroll')
 p.wait_for_function('before=>Array.from(document.querySelectorAll("[data-lock]"),x=>x.value).sort().join()!==before',arg=before)
 assert p.locator('[data-lock]:checked').input_value()==keep
 print('Reroll retained locked dish')
 p.once('dialog',lambda a:a.accept());tap('acceptWeek')
 tap('cookAll')
 p.locator('form#cookSetup button.primary').click()
 shot('cook')
 if p.locator('#chickenPrep').count():p.locator('#chickenPrep button.primary').click()
 p.locator('button[data-do^="startStep"]').first.click()
 p.locator('button[data-do^="nextStep"]').first.click()
 tap('close')
 go('Shop')
 shot('shop')
 tap('compare');shot('compare');tap('close')
 tap('carry');p.once('dialog',lambda a:a.accept());p.locator('#carry button.primary').click()
 go('Recipes')
 tap('recipe honey')
 shot('recipe')
 tap('edit')
 assert not p.locator('#gemini').count()
 p.locator('#photo').set_input_files('public/images/banana-oats.jpg')
 p.locator('#previewPhoto img[src^="data:"]').wait_for()
 tap('close')
 p.set_viewport_size({'width':1440,'height':900})
 go('Products');shot('catalog')
 go('Plan');tap('cookAll');tap('resume');shot('board')
 tap('close')
 p.wait_for_function('()=>document.documentElement.dataset.sync==="Synced"')
 assert not errors,errors
 print('New flows OK')
 c.close()
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3','--js-flags=--max-old-space-size=512'])
 try:main(b)
 finally:b.close()
