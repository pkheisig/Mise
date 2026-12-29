"""Check both recipes and real pack totals without touching an existing kitchen."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = os.getenv('MISE_URL', 'http://localhost:8894/')
shots = os.getenv('MISE_BUDGET_SHOTS')

def run(browser):
    context = browser.new_context(viewport={'width': 390, 'height': 850})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    page.goto(root)
    loc = page.locator
    def tap(action):
        loc('[data-do="'+action+'"]').first.click()
    def check(view):
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        assert loc('dialog').evaluate('d=>!d.open||d.scrollWidth<=d.clientWidth+1')
        assert not errors, errors
        if shots:
            page.screenshot(path=Path(shots)/(view+'.png'))

    loc('article').first.wait_for()
    page.wait_for_function('()=>document.documentElement.dataset.sync==="Synced"')
    tap('budgetView')
    assert loc('article').count()==116
    check('recipes')
    tap('recipe value-new-chicken-sesame-mushroom-udon')
    assert '€4.96' in loc('.editions').inner_text()
    assert 'Dry mie noodles' in loc('dialog').inner_text()
    tap('more')
    tap('edition new-chicken-sesame-mushroom-udon')
    assert loc('#qty').input_value()=='2'
    assert 'Ready-to-cook udon noodles' in loc('dialog').inner_text()
    assert '€7.47' in loc('.editions').inner_text()
    check('comparison')
    tap('close')
    page.set_viewport_size({'width':320,'height':750})
    page.evaluate('scrollTo(0,0)')
    check('narrow')
    loc('nav [data-go=Plan]').click()
    tap('generate')
    loc('#auto [name=budget]').fill('70')
    assert loc('#auto [name=useValue]').is_checked()
    loc('#auto .primary').click()
    loc('[data-do=acceptWeek]').wait_for()
    def amount():
        text=loc('#proposal .total b').first.inner_text()
        assert 'over' not in text, text
        return float(text.split(' / ')[0].strip('€'))
    assert amount()<=70
    check('week')
    previous=loc('[data-lock]').evaluate_all('a=>a.map(x=>x.value).sort().join()')
    tap('reroll')
    page.wait_for_function('a=>document.querySelectorAll("[data-lock]").length===6 && Array.from(document.querySelectorAll("[data-lock]"),x=>x.value).sort().join()!==a',arg=previous)
    total=amount()
    assert total<=70
    page.once('dialog',lambda a:a.accept())
    tap('acceptWeek')
    loc('nav [data-go=Shop]').click()
    assert f'€{total:.2f}' in loc('.shopping').inner_text()
    assert 'Sunflower oil' in loc('main').inner_text()
    check('shopping')
    page.wait_for_function('()=>document.documentElement.dataset.sync==="Synced"')
    page.set_viewport_size({'width':1440,'height':900})
    page.reload()
    loc('article').first.wait_for()
    assert loc('.budgetView').get_attribute('aria-pressed')=='true'
    check('desktop')
    loc('nav [data-go=Plan]').click()
    tap('generate')
    assert loc('#auto [name=budget]').input_value()=='70'
    loc('#auto [name=useValue]').uncheck()
    loc('#auto .primary').click()
    loc('[data-do=acceptWeek]').wait_for()
    assert 'over' in loc('#proposal .total b').first.inner_text()
    assert loc('[data-do=acceptWeek]').inner_text()=='Use anyway'
    check('over')
    tap('close')
    tap('presets')
    assert '€68.90' in loc('[data-do=valueWeek]').inner_text()
    page.once('dialog',lambda a:a.accept())
    tap('valueWeek')
    loc('nav [data-go=Shop]').click()
    assert '€68.90' in loc('.shopping').inner_text()
    assert loc('[data-stock=chicken]').count()==1
    assert 'Pandan rice' in loc('main').inner_text()
    check('preset')
    context.close()
    print(f'Editions, quantities, €70 plan, reroll, basket (€{total:.2f}), reload and overrun passed')

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3'])
    try:
        run(browser)
    finally:
        browser.close()
