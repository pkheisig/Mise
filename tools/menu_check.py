"""Verify weekly menu sync and meal suggestions using isolated browser contexts."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

root = os.getenv('MISE_URL', 'http://localhost:8894/')
shots = os.getenv('MISE_MENU_SHOTS')

def test(browser):
    errors = []
    def visit(width, url, theme):
        context = browser.new_context(viewport={'width': width, 'height': 850}, color_scheme=theme)
        p = context.new_page()
        p.set_default_timeout(12000)
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto(url)
        p.locator('article').first.wait_for()
        p.wait_for_function('()=>document.documentElement.dataset.sync==="Synced"')
        return p

    p = visit(1280, root, 'light')
    def tap(action):
        p.locator('[data-do="'+action+'"]').first.click()
    def nav(name):
        p.locator('nav [data-go='+name+']').click()
    def sync():
        p.wait_for_function('()=>document.documentElement.dataset.sync==="Synced"')
    def check(view):
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        assert p.locator('dialog').evaluate("d=>!d.open||d.scrollWidth<=d.clientWidth+1")
        assert not errors, errors
        if shots:
            p.screenshot(path=Path(shots)/(view+'.png'))

    tap('presets')
    tap('saveMenu')
    p.locator('#menuForm input[name=title]').fill('Four + three')
    p.locator('#menuForm .primary').click()
    assert '€99.75' in p.locator('.menuRow').inner_text()
    sync()
    # The synthetic link is only used in memory in this test.
    paired = root+'#join='+p.evaluate('localStorage.getItem("kitchen")')
    p.context.close()
    p = visit(390, paired, 'dark')
    nav('Plan')
    tap('next')
    tap('presets')
    p.locator('.menuRow').click()
    assert p.locator('.menuDay').count()==2
    assert 'Mon–Thu' in p.locator('.menuDay').first.inner_text()
    check('saved')
    p.locator('[data-do^="applyMenu "]').click()
    nav('Shop')
    assert '€99.75' in p.locator('.shopping').inner_text()
    p.locator('[data-stock=chicken]').fill('350')
    p.locator('[data-stock=chicken]').press('Tab')
    nav('Plan')
    tap('presets')
    assert '€94.76' in p.locator('.menuRow').inner_text()
    p.locator('.menuRow').click()
    p.locator('[data-do^="renameMenu "]').click()
    p.locator('#menuForm input[name=title]').fill('Easy lunches')
    p.locator('#menuForm .primary').click()
    assert 'Easy lunches' in p.locator('.menuRow').inner_text()
    tap('close')
    nav('Shop')
    tap('ideas')
    p.locator('#useIngredient').select_option('banana')
    assert 'No extra cost' in p.locator('.rank').first.inner_text()
    tap('ideaQty 1')
    assert '+€3.94' in p.locator('.rank').first.inner_text()
    check('suggestions')
    tap('recipe banana-oats')
    assert 'Uses 240 of 360 g' in p.locator('dialog').inner_text()
    assert '€98.70' in p.locator('dialog').inner_text()
    tap('pickDetail banana-oats')
    p.locator('#quick button.primary').click()
    assert '€98.70' in p.locator('.shopping').inner_text()
    tap('undo')
    assert '€94.76' in p.locator('.shopping').inner_text()
    nav('Plan')
    p.locator('.focusDay [data-do^="swap "]').first.click()
    tap('ideas')
    assert 'Swap' in p.locator('h1').inner_text()
    p.locator('.quickPlan').first.click()
    after=p.locator('#batchPrice b').first.inner_text().split(' / ')[0]
    p.locator('#quick .primary').click()
    assert after in p.locator('.planBasket').inner_text()
    tap('presets')
    p.locator('.menuRow').click()
    p.once('dialog',lambda a:a.accept())
    p.locator('[data-do^="updateMenu "]').click()
    p.once('dialog',lambda a:a.accept())
    p.locator('[data-do^="deleteMenu "]').click()
    assert p.locator('.menuRow').count()==0
    tap('close')
    tap('generate')
    assert p.locator('[name=usePacks]').is_checked()
    p.locator('#auto .primary').click()
    p.locator('.unused summary').click()
    check('unused')
    tap('close')
    sync()
    p.context.close()
    p=visit(320,paired,'light')
    nav('Plan')
    tap('presets')
    assert not p.locator('.menuRow').count()
    check('narrow')
    p.context.close()
    print('Synced save, reuse, repricing, rename, suggestions, swap, Undo, update, delete and generator OK')

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3'])
    try:
        test(browser)
    finally:
        browser.close()
