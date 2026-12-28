from playwright.sync_api import sync_playwright
from pathlib import Path
import os
root=os.getenv('MISE_URL','https://mise-kitchen.pkheisig.workers.dev/')
out=Path.home()/'.codex/runtime/mise-filters'
out.mkdir(parents=True,exist_ok=True)
def qa(b):
 c=b.new_context(viewport={'width':390,'height':844},color_scheme='light')
 p=c.new_page();p.set_default_timeout(5000)
 errs=[]
 p.on('pageerror',lambda e:(errs.append(str(e)),print('Page error',e)))
 p.on('response',lambda r:errs.append((r.status,r.url.split('/')[-1])) if r.status>=400 and r.url.startswith(root) else None)
 p.goto(root)
 def tap(a):p.locator('[data-do="'+a+'"]').first.click()
 def shot(name):
  p.wait_for_timeout(200)
  p.screenshot(path=out/(name+'.png'))
  assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),name
  assert p.evaluate("!document.querySelector('dialog').open||document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1"),name
 p.locator('article').first.wait_for()
 p.wait_for_function('()=>document.querySelector("#sync").textContent==="Synced"')
 assert p.locator('article').count()==100
 tap('settings');p.locator('[name=theme][value=dark]').check()
 shot('settings')
 p.locator('#settings button.primary,form#settings button.primary').last.click()
 shot('dark')
 tap('filters')
 p.locator('[name=minutes]').fill('40')
 p.locator('#ingredientSearch').fill('rice')
 p.locator('input[name=include][value=rice]').check()
 shot('filters')
 p.locator('#showResults').click()
 assert 0<p.locator('article').count()<100
 p.locator('#sort').select_option(label='Most iron')
 shot('iron')
 tap('recipe honey')
 tap('rate honey 5')
 p.locator('.nutrition summary').first.click()
 assert 'Selenium' in p.locator('.nutrition').inner_text()
 assert 'Fibre' in p.locator('.nutritionSummary').first.inner_text()
 shot('micros')
 tap('close');tap('resetFilters')
 p.locator('nav [data-go=Shop]').click()
 tap('reviewCart')
 shot('cart')
 first=p.locator('[data-staple]').first
 key=first.get_attribute('data-staple')
 first.check()
 assert not p.locator('[data-cart="'+key+'"]').is_checked()
 p.locator('#extraSearch').fill('oats');tap('extra oats')
 assert int(p.locator('[data-total=oats]').input_value())>=1
 p.locator('[data-total=oats]').fill('2')
 p.locator('[data-total=oats]').press('Tab')
 p.wait_for_function('()=>document.querySelector("#sync").textContent==="Synced"')
 tap('close');p.reload()
 p.locator('article').first.wait_for()
 assert p.locator('html').get_attribute('data-theme')=='dark'
 p.set_viewport_size({'width':1400,'height':890})
 shot('desktop')
 p.locator('nav [data-go=Shop]').click()
 tap('reviewCart')
 assert p.locator('[data-total=oats]').input_value()=='2'
 assert not p.locator('[data-cart="'+key+'"]').is_checked()
 tap('close')
 p.locator('nav [data-go=Recipes]').click()
 tap('settings');tap('connections')
 p.locator('#connect [name=name]').fill('UI test')
 p.locator('#connect button').click()
 p.locator('#token').wait_for()
 tap('connections')
 p.once('dialog',lambda a:a.accept())
 p.locator('[data-do^="revoke "]').first.click()
 p.locator('#connect').wait_for()
 assert not errs,errs
 print('100 recipes, filter, ranking, nutrition, dark, ratings, basket, persistence & grant controls OK')
 c.close()
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3','--js-flags=--max-old-space-size=512'])
 try:qa(b)
 finally:b.close()
