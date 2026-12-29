"""Exercise grouped chicken prep in an isolated synced kitchen."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

root = os.getenv('MISE_URL', 'http://localhost:8894/')
shots = os.getenv('MISE_BATCH_SHOTS')

def run(browser):
    context=browser.new_context(viewport={'width':390,'height':852})
    errors=[]
    p=context.new_page()
    p.set_default_timeout(12000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    loc=p.locator
    def tap(action):
        loc('[data-do="'+action+'"]').first.click()
    def sync():
        p.wait_for_function('()=>document.documentElement.dataset.sync==="Synced"')
    def check(view):
        assert not errors,errors
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        assert loc('dialog').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        if shots:
            p.screenshot(path=Path(shots)/(view+'.png'))

    p.goto(root)
    loc('article').first.wait_for()
    sync()
    loc('nav [data-go=Plan]').click()
    tap('generate')
    loc('input[name=budget]').fill('70')
    loc('input[name=batchChicken]').check()
    loc('#auto button.primary').click()
    loc('[data-do=acceptWeek]').wait_for()
    assert '2,100 g chicken' in loc('#proposal').inner_text()
    assert 'over' not in loc('#proposal .total').first.inner_text()
    check('plan')
    tap('close')
    tap('presets')
    p.once('dialog',lambda a:a.accept())
    tap('valueWeek')
    loc('[data-do^="add "]:visible').first.click()
    assert loc('#sort').input_value()=='Pairs well'
    assert 'Share chicken' in loc('#results .rank').first.inner_text()
    tap('cancelPick')
    loc('nav [data-go=Recipes]').click()
    loc('#sort').select_option('Pairs well')
    assert loc('#results .rank').count()>3
    tap('recipe value-pesto-pasta')
    assert loc('.companions .row').count()==3
    loc('.companions summary').scroll_into_view_if_needed()
    check('pairButton')
    loc('.companions summary').click()
    loc('.companions').scroll_into_view_if_needed()
    check('companions')
    loc('.companions [data-do^="quick "]').first.click()
    assert loc('#quick').is_visible()
    tap('close')
    loc('nav [data-go=Plan]').click()
    tap('cookAll')
    assert loc('[name=chickenMethod]').input_value()=='pot'
    count=loc('[name=count-value-pesto-pasta]')
    count.fill('2')
    assert '1,800 g' in loc('#chickenTotal').inner_text()
    count.fill('4')
    assert '2,100 g' in loc('#chickenTotal').inner_text()
    check('setup')
    loc('#cookSetup button.primary').click()
    assert loc('#chickenPrep').is_visible()
    assert loc('#board section').count()==0
    assert '74°C' in loc('#chickenPrep').inner_text()
    loc('[name=cooked]').fill('1680')
    assert loc('#chickenSplit b').all_inner_texts()==['480 g','480 g','360 g','360 g']
    check('cook')
    tap('baseDone wi470852')
    assert loc('[name=cooked]').input_value()=='1680'
    loc('#chickenPrep button.primary').click()
    assert loc('#board section').count()==4
    assert '480 g cooked chicken' in loc('#board').inner_text()
    assert '840 g dry pasta' in loc('dialog').inner_text()
    assert not loc('[data-do="baseDone wi470852"]').count()
    tap('baseDone pasta')
    check('split')
    sync()
    p.reload()
    loc('article').first.wait_for()
    sync()
    loc('nav [data-go=Plan]').click()
    tap('generate')
    assert loc('input[name=batchChicken]').is_checked()
    tap('close')
    tap('cookAll')
    tap('resume')
    assert '480 g cooked chicken' in loc('#board').inner_text()
    assert not loc('[data-do^="baseDone "]').count()
    p.set_viewport_size({'width':320,'height':760})
    check('resume')
    for _ in range(30):
        if loc('[data-do=finishCook]').count():
            break
        assert 'pan-fry' not in loc('#board').inner_text().lower()
        loc('[data-do^="nextStep "]').first.click()
    assert 'Freeze' in loc('dialog').inner_text()
    tap('finishCook')
    p.set_viewport_size({'width':1350,'height':900})
    tap('cookAll')
    loc('[name=chickenMethod]').select_option('air')
    loc('#cookSetup button.primary').click()
    assert 'single layer' in loc('#chickenPrep').inner_text()
    check('air')
    loc('#chickenPrep button.primary').click()
    assert '28.6% cooked chicken' in loc('#board').inner_text()
    assert not errors,errors
    context.close()
    print('€70 chicken prep, 14 portions, cooked split, both starches, reload, finish and air fryer OK')

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3'])
    try:
        run(browser)
    finally:
        browser.close()
