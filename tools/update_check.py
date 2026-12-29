"""Verify mobile refresh and synced menu visibility in an isolated kitchen."""
import os, secrets, datetime
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

version=int((Path(__file__).resolve().parents[1]/'android/version').read_text())
root=os.getenv('MISE_URL','http://localhost:8894/').rstrip('/')+'/'
def check(browser):
    context=browser.new_context(viewport={'width':390,'height':845},color_scheme='dark',
        user_agent=f'Chrome/140 MiseAndroid/{version}',service_workers='block')
    key=secrets.token_hex(32)
    # Simulate an Android webview without AbortSignal.timeout.
    context.add_init_script("delete AbortSignal.timeout;localStorage.setItem('kitchen','"+key+"')")
    monday=datetime.date.today()
    monday+=datetime.timedelta(days=7-monday.weekday())
    updates=[{'id':'start:week','rev':0,'value':str(monday)}]
    for i in range(7):
        ids=['value-new-cottage-cucumber-lemon-toast','value-teriyaki-rice' if i<4 else 'value-new-chicken-mozzarella-tomato-pasta',
             'value-pesto-pasta' if i<4 else 'value-new-chicken-broccoli-peanut-rice','value-banana-oats']
        updates.append({'id':'plan:'+str(monday+datetime.timedelta(days=i)),'rev':0,'value':[{'id':k,'qty':1} for k in ids]})
    headers={'Authorization':'Bearer '+key}
    response=context.request.post(root+'api/sync',headers=headers,data={'since':0,'updates':updates})
    assert response.status==200
    p=context.new_page()
    p.set_default_timeout(7000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    loc=p.locator
    calls=[]
    def release(route):
        calls.append(True)
        if len(calls)==2:
            return route.fulfill(status=503,body='Offline')
        route.continue_()
    p.route('**/android/latest.json*',release)
    with p.expect_response('**/android/latest.json') as metadata:
        p.goto(root)
    assert metadata.value.ok
    loc('article').first.wait_for()
    loc('nav [data-go=Plan]').click()
    loc('[data-do=next]').click()
    loc('#preferences').click()
    loc('[data-do=checkApk]').click()
    expect(loc('#toast')).to_have_text('Mise is up to date')
    assert len(calls)>=3
    expect(loc('#syncState')).to_have_text('Synced')
    loc('[data-do=close]').click()
    expect(loc('[data-do^="planned "]')).to_have_count(28)
    assert 'Teriyaki Chicken Rice' in loc('main').inner_text()
    assert '€0.00' not in loc('main').inner_text()
    print('Synced 28 meals with no AbortSignal.timeout, manual update retry passed')
    p.route('**/android/latest.json*',lambda r:r.fulfill(json={'versionCode':version,'app':'/app-new.js'}))
    loc('#preferences').click()
    loc('[data-do=checkApk]').click()
    loc('#apkControl [data-do=refreshApp]').click()
    expect(loc('[data-do^="planned "]')).to_have_count(28)
    assert p.evaluate("localStorage.getItem('kitchen')") == key
    assert not errors,errors
    print('Web release detected independently of APK, reload kept kitchen and week')
    p.unroute('**/android/latest.json*')
    update={'id':'plan:'+str(monday+datetime.timedelta(days=7)),'rev':0,'value':[{'id':'future-dish','qty':1}]}
    assert context.request.post(root+'api/sync',headers=headers,data={'since':0,'updates':[update]}).ok
    p.reload()
    loc('nav [data-go=Plan]').click()
    loc('[data-do=next]').click()
    expect(loc('[data-do^="planned "]')).to_have_count(28)
    loc('[data-do=next]').click()
    expect(loc('main [data-do=refreshApp]')).to_be_visible()
    assert '€0.00' not in loc('main').inner_text()
    loc('nav [data-go=Shop]').click()
    expect(loc('main [data-do=refreshApp]')).to_be_visible()
    assert not loc('[data-do=reviewCart]').count()
    print('Unknown recipe prevents misleading empty week and incomplete shopping list')
    context.close()

    # Emulate a device with an obsolete cached root, keeping the real worker.
    c=browser.new_context()
    p=c.new_page()
    p.add_init_script("localStorage.setItem('kitchen','"+key+"')")
    p.goto(root)
    p.evaluate('''async()=>{await navigator.serviceWorker.ready
      const cache=await caches.open((await caches.keys()).find(k=>k.startsWith('mise-')))
      await cache.put('/',new Response('<body>Old catalog</body>',{headers:{'Content-Type':'text/html'}}))
    }''')
    p.reload()
    expect(p.locator('body')).to_have_text('Old catalog')
    p.goto(root+'open')
    p.locator('nav [data-go=Plan]').click()
    p.locator('[data-do=next]').click()
    expect(p.locator('[data-do^="planned "]')).to_have_count(28)
    assert p.evaluate("localStorage.getItem('kitchen')") == key
    print('Fresh launch bypassed cached root and recovered the existing plan')
    c.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--renderer-process-limit=3'])
    try: check(browser)
    finally: browser.close()
