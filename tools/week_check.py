"""Exercise planning with isolated kitchens, without requesting an AH transfer."""
import os
from pathlib import Path
from statistics import median
from time import perf_counter
from playwright.sync_api import sync_playwright

root = os.getenv('MISE_URL', 'http://localhost:8894/')
shots = os.getenv('MISE_WEEK_SHOTS')
menu = [('cottage-toast', 0, 7), ('balsamic-caprese', 0, 4), ('tomato-mozzarella', 4, 3),
        ('pesto-pasta', 0, 4), ('mushroom-pasta', 4, 3), ('banana-oats', 0, 7)]

def visit(browser, mode):
    context = browser.new_context(viewport={'width': 1440, 'height': 900})
    p = context.new_page()
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(10000)
    p.goto(root)
    p.wait_for_function('()=>document.documentElement.dataset.sync==="Synced"')
    actions = []
    def click(selector):
        p.locator(selector).first.click()
        actions.append(selector)
    def tap(name):
        click('[data-do="'+name+'"]')
    def drag(key, at):
        source = p.locator('.cover[data-do="recipe '+key+'"]')
        source.scroll_into_view_if_needed()
        source.drag_to(p.locator('aside [data-drop]').nth(at))
        actions.append('drag')
    def check(view):
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        assert p.locator('dialog').evaluate('d=>!d.open||d.scrollWidth<=d.clientWidth+1')
        if shots:
            p.screenshot(path=Path(shots)/(view+'.png'))
    def nav(name):
        click('nav [data-go='+name+']')

    start = perf_counter()
    if mode == 'verify':
        assert '€99.75' in p.locator('aside').inner_text()
        tap('layout')
        p.locator('.compact article').first.wait_for()
        check('list')
        drag('honey', 0)
        check('occupied')
        p.locator('#replaceSlot input').check()
        tap('spanDays 4')
        assert p.locator('aside [data-do="schedule honey"]').count()==4
        assert p.locator('aside [data-do="schedule balsamic-caprese"]').count()==0
        tap('undo')
        assert p.locator('aside [data-do="schedule balsamic-caprese"]').count()==4
        tap('next')
        drag('cottage-toast', 0)
        check('packs')
        assert 'Same packs' in p.locator('[data-do="spanDays 3"]').inner_text()
        tap('spanDays 3')
        assert '€8.75' in p.locator('aside').inner_text()
        tap('reviewCart')
        p.locator('[data-cart]').first.uncheck()
        tap('close')
        tap('quick honey')
        p.locator('#batchDays input').nth(3).check()
        value=p.locator('#batchPrice b').last.inner_text().split(' / ')[0]
        click('#quick button.primary')
        assert value in p.locator('aside').inner_text()
        nav('Plan')
        for width in (320,390,760,1024,1440):
            p.set_viewport_size({'width':width,'height':844})
            check('plan'+str(width))
        p.set_viewport_size({'width':390,'height':844})
        click('.jumpWeek button:last-child')
        assert p.locator('.day:visible').count()==1
        assert p.locator('.focusDay h2').inner_text().startswith('Sun')
        click('.jumpWeek button:first-child')
        nav('Diary')
        click('[data-do^="logPlanned "]')
        tap('logall')
        assert p.locator('[data-do^="unlog "]').count()==2
        assert not p.locator('[data-do=logall]').count()
        tap('undo')
        assert p.locator('[data-do^="unlog "]').count()==1
        check('diary')
        nav('Plan')
        tap('generate')
        p.locator('#auto summary').first.click()
        p.locator('#find-preferred').fill('chicken')
        assert not p.locator('#auto label:visible').filter(has_text='Olive oil').count()
        p.locator('#auto [name=minutes]').fill('20')
        click('#auto button.primary')
        current=p.locator('#proposal .nutritionSummary').inner_text()
        p.locator('[data-portion]').first.select_option('0.5')
        assert current!=p.locator('#proposal .nutritionSummary').inner_text()
        check('portions')
        tap('close')
        nav('Recipes')
        p.set_viewport_size({'width':320,'height':760})
        tap('quick honey')
        check('small')
        assert not errors,errors
        print('List drag, replace, Undo, shared packs, exclusions, mobile planner, diary and generator passed.')
        context.close()
        return
    tap('next')
    if mode=='auto':
        tap('generate now')
        tap('acceptWeek')
    else:
        for key,at,n in menu:
            if mode=='drag':
                drag(key,at)
            else:
                tap('quick '+key)
            tap('spanDays '+str(n))
    tap('reviewCart')
    p.locator('dialog .cartline').first.wait_for()
    elapsed=perf_counter()-start
    if mode!='auto':
        assert '99.75' in p.locator('[data-do=sendCart]').inner_text()
        assert p.locator('.dropDay').evaluate_all("ds=>ds.every(d=>d.querySelectorAll('.tiny').length===4)")
        for key,at,n in menu:
            assert p.locator('.dropDay').evaluate_all("""(ds,key)=>ds.flatMap((d,i)=>d.querySelector('[data-do="schedule '+key+'"]')?[i]:[])""",key)==list(range(at,at+n))
    assert not errors, errors
    print(mode, len(actions), 'actions', round(elapsed,3), 'seconds', p.locator('[data-do=sendCart]').inner_text(),flush=True)
    context.close()
    return elapsed

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3','--js-flags=--max-old-space-size=512'])
    try:
        visit(browser,'verify')
        for mode in ('auto','drag','click'):
            print('Median',mode,median(visit(browser,mode) for _ in range(int(os.getenv('MISE_WEEK_RUNS','1')))))
    finally:
        browser.close()
