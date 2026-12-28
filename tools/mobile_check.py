"""Mise Android web UI and AH DOM contract in a synthetic browser. No AH writes."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os

root = os.environ.get('MISE_URL', 'http://localhost:8894/')
base = Path(__file__).resolve().parents[1]

def run(browser):
    context = browser.new_context(viewport={'width': 390, 'height': 850}, user_agent='Chrome/140 MiseAndroid/4')
    page = context.new_page()
    page.set_default_timeout(10000)
    errors, requests = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    def image(route):
        requests.append(route.request.url)
        route.fulfill(path=base/'public/192.png', content_type='image/png', headers={'Access-Control-Allow-Origin': '*'})
    page.route('https://static.ah.nl/**', image)
    page.route('https://images.openfoodfacts.org/**', image)
    page.route('**/native/basket', lambda r: r.fulfill(status=204))
    page.goto(root)
    def tap(s):
        page.locator('[data-do="'+s+'"]').first.click()
    def go(s):
        page.locator('nav [data-go="'+s+'"]').click()
    def sync():
        page.wait_for_function('()=>document.documentElement.dataset.sync==="Synced"')
    def images():
        page.wait_for_function('''()=>[...document.querySelectorAll('.prod .thumb')].slice(0,5).every(e=>e.querySelector('img')?.naturalWidth)''')
    sync()
    assert not page.locator('header #sync').count()
    page.evaluate('navigator.serviceWorker.ready.then(()=>true)')
    tap('recipe new-warm-raisin-nut-oats')
    assert page.locator('.hero img').evaluate('''async e=>{await e.decode();return Math.abs(e.width/e.height-e.naturalWidth/e.naturalHeight)<.02}''')
    tap('close')
    go('Products')
    images()
    page.wait_for_timeout(600)
    assert 'Chicken thigh strips' in page.locator('.prod').first.inner_text()
    assert requests and len(requests)==len(set(requests))
    before = len(requests)
    if os.getenv('MISE_TEST_UPDATE') and root.startswith('http://localhost:'):
        path = base/'dist/sw.js'
        original = path.read_text()
        try:
            path.write_text(original.replace('const version="mise-', 'const version="mise-upgrade-', 1))
            page.wait_for_timeout(1000)
            page.evaluate('''async()=>{const r=await navigator.serviceWorker.ready;await r.update()}''')
            page.wait_for_function('''async()=> (await caches.keys()).some(k=>k.startsWith('mise-upgrade-'))''')
            page.wait_for_function('''async()=> (await caches.keys()).every(k=>!k.startsWith('mise-')||k.startsWith('mise-upgrade-'))''')
        finally:
            path.write_text(original)
    page.reload()
    go('Products')
    images()
    page.wait_for_timeout(500)
    assert len(requests)==before, (before,len(requests))
    page.evaluate("""()=>{const item=document.createElement('mise-pack');item.dataset.src='https://static.ah.nl/changed?revLabel=2';document.body.prepend(item)}""")
    page.locator('body > mise-pack img').wait_for()
    assert len(requests)==before+1
    print('Cached',before,'photos, unchanged requests 0, changed requests 1')
    page.locator('#retailer').select_option('de-rewe')
    page.locator('#coverage').select_option('photo')
    page.locator('.shelfItem .name').first.wait_for()
    page.locator('.shelfItem img').first.wait_for()
    page.locator('.shelfItem .name').first.click()
    page.locator('.packDetail img').wait_for()
    tap('close')
    go('Plan')
    tap('generate')
    assert 'Olive oil' in page.locator('#auto').inner_text() or 'Olive oil' in page.locator('#auto').text_content()
    assert 'Olijfolie' not in page.locator('#auto').text_content()
    tap('close')
    page.locator('.day.focusDay [data-do^="add "]').first.click()
    tap('filter Breakfast')
    page.locator('#search').fill('overnight')
    page.locator('#sort').select_option(label='Most protein')
    assert not page.locator('#choice').count()
    tap('quick apple-oats')
    tap('quickStep 1')
    page.locator('#quick button.primary').click()
    first=page.locator('.day.focusDay')
    assert 'Apple Cinnamon Overnight Oats' in first.inner_text()
    first.locator('[data-do^="swap "]').last.click()
    tap('quick carrot-oats')
    assert page.locator('#quick [name=qty]').input_value()=='2'
    page.locator('#quick button.primary').click()
    assert 'Carrot Cake Overnight Oats' in first.inner_text() and 'Apple Cinnamon Overnight Oats' not in first.inner_text()
    go('Recipes')
    tap('quick blueberry-oats')
    page.locator('#quick button.primary').click()
    go('Plan')
    assert 'Blueberry Peanut Oats' in page.locator('.days').inner_text()
    go('Shop')
    tap('reviewCart')
    page.locator('[data-cart=oil]').uncheck()
    page.locator('[data-total=chicken]').fill('2')
    page.locator('[data-total=chicken]').press('Tab')
    sync()
    with page.expect_request('**/native/basket'):
        tap('sendCart')
    items=page.evaluate('window.miseBasket')
    assert any(i['sku']=='wi531832' and i['target']==2 for i in items)
    oil=page.locator('[data-stock=oil]').locator('xpath=../..').locator('a').get_attribute('href')
    assert not any(i['url']==oil for i in items)
    page.evaluate("items=>window.miseBasketResult(Object.fromEntries(items.map(i=>[i.sku,i.target])),1)",items)
    assert '1 pack added' in page.locator('#job').inner_text()
    assert 'Recheck' in page.locator('[data-do=sendCart]').inner_text()
    tap('close')
    tap('next')
    tap('reviewCart')
    page.locator('#extraSearch').fill('Elstar')
    tap('extra apple')
    with page.expect_request('**/native/basket'):
        tap('sendCart')
    page.evaluate("window.miseBasketResult({wi123209:1},1)")
    assert 'Recheck' in page.locator('[data-do=sendCart]').inner_text()
    assert '€0.00' in page.locator('.shopping').inner_text()
    assert not errors, errors
    print('Planner, portion-preserving swap, direct add, English preferences and native payload passed.')
    context.close()

def ah_fixture(browser):
    page=browser.new_page()
    page.route('https://www.ah.nl/**',lambda r:r.fulfill(content_type='text/html',body='<main></main>'))
    page.goto('https://www.ah.nl/mijnlijst')
    script=(base/'android/assets/ah.js').read_text()
    def read(args):
        return page.evaluate(script+'('+args+')')
    page.locator('main').evaluate("e=>e.innerText='Winkelmandje'")
    assert read('null,0,false') is None
    page.locator('main').evaluate("e=>e.innerText='Winkelmandje\\nJe winkelmandje is nog leeg'")
    assert read('null,0,false')=={}
    page.evaluate("document.body.insertAdjacentHTML('afterbegin','<header><button>Inloggen</button></header>')")
    assert read('null,0,false')=='login'
    page.set_content("""<main>Winkelmandje<div data-testid="myl-lane-product"><a href="/producten/product/wi123/foo">Example</a><input data-testid="quantity-stepper-quantity-input" value="2"></div></main>""")
    assert read('null,0,false')=={'wi123':2}
    page.goto('https://www.ah.nl/producten/product/wi123/foo')
    page.set_content("""<div data-testid="pdp-hero-basket-actions"><input data-testid="quantity-stepper-quantity-input" value="0">
        <button data-testid="pdp-hero-basket-actions-add-to-cart-button" onclick="document.querySelector('input').value++">Add</button>
        <button data-testid="quantity-stepper-increase-button" onclick="document.querySelector('input').value++">Increase</button></div>""")
    assert read('"wi222",0,true') is None and read('"wi123",1,true') is False
    assert read('"wi123",0,true') is True and read('"wi123",0,true') is False
    assert read('"wi123",1,true') is True and read('"wi123",2,false')==2
    print('AH fixture passed for loading, empty, populated, SKU mismatch and quantity safeguards.')
    page.close()

with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3']) as browser:
        ah_fixture(browser)
        run(browser)
