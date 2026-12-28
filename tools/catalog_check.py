"""Browser checks for a local Mise test Worker with fresh synthetic data."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = os.environ.get('MISE_URL', 'http://localhost:8894/')
def run(browser):
    context = browser.new_context(viewport={'width': 1360, 'height': 850})
    page = context.new_page()
    page.set_default_timeout(6500)
    requests, errors = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: requests.append(r.url) if '/catalog/' in r.url else None)
    page.goto(root)
    page.locator('nav [data-go=Products]').click()
    def fits():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        if page.locator('dialog[open]').count():
            assert page.locator('dialog').evaluate('d=>d.scrollWidth <= d.clientWidth+1')
    def snap(name):
        fits()
        if 'MISE_SHOTS' in os.environ:
            page.screenshot(path=Path(os.environ['MISE_SHOTS'])/(name+'.png'))
    assert not requests
    picker=page.locator('#retailer')
    q=page.locator('#search')
    first=page.locator('.shelfItem .name').first
    picker.select_option('nl-jumbo')
    q.fill('kipfilet')
    first.wait_for()
    assert 'chicken' in first.inner_text().lower() or 'kipfilet' in first.inner_text().lower()
    assert len(requests)==1
    snap('desktop')
    page.set_viewport_size({'width': 390, 'height': 840})
    page.evaluate("document.documentElement.dataset.theme='dark'")
    snap('mobile')
    page.locator('#coverage').select_option('priced')
    page.locator('#marketOrder').select_option('unit')
    q.fill('Aldelis kipfilet naturel')
    first.click()
    fits()
    assert page.locator('.packDetail a').get_attribute('href').startswith('https://www.jumbo.com/')
    page.locator('[data-do^="saveListing "]').click()
    f=page.locator('#productForm')
    assert f.locator('a').first.get_attribute('href').startswith('https://www.jumbo.com/')
    assert f.locator('[name=url]').input_value()==''
    assert f.locator('[name=size]').input_value()=='155'
    f.locator('[name=generic]').select_option('chicken')
    f.locator('[data-do=estimate]').click()
    assert f.locator('[name=kcal]').input_value()
    fits()
    f.locator('button.primary').click()
    page.locator('dialog').wait_for(state='hidden')
    picker.select_option('de-edeka')
    picker.select_option('de-rewe')
    assert q.input_value()=='Aldelis kipfilet naturel'
    page.locator('#coverage').select_option('complete')
    q.fill('milch')
    first.wait_for()
    assert first.inner_text().strip()
    page.set_viewport_size({'width':320,'height':750})
    snap('small')
    first.click()
    fits()
    assert page.locator('.packDetail a').get_attribute('href').startswith('https://world.openfoodfacts.org/')
    page.locator('[data-do^="saveListing "]').click()
    assert f.locator('[name=url]').input_value()==''
    for field in ['price','size','protein','kcal','fat','carbs']:
        assert f.locator('[name='+field+']').input_value()
    page.locator('dialog [data-do=close]').click()
    picker.select_option('')
    q.fill('Aldelis kipfilet naturel')
    assert 'Jumbo' in page.locator('.prod').first.inner_text()
    page.reload()
    page.locator('nav [data-go=Products]').click()
    q.fill('Aldelis kipfilet naturel')
    page.locator('.prod .name').first.click()
    assert 'Estimate' in page.locator('dialog').inner_text()
    assert not errors, errors
    print('Store selection, search, price sort, import, persistence and responsive checks passed.')
    context.close()

with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3','--js-flags=--max-old-space-size=512']) as browser:
        run(browser)
