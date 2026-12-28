"""Check the real Chrome kitchen without printing the key or basket contents."""
from ah_import import call
from sync_ah import ROOT
import time
def verify():
    if call('status','--json').get('connected') is not True:raise RuntimeError('Chrome offline')
    tab=call('navigate',ROOT+'/')['tab']
    try:
        time.sleep(2.5)
        result=call('eval',tab,"""(async()=>{
          if(location.origin!=='https://mise-kitchen.pkheisig.workers.dev')return null
          const tap=s=>document.querySelector(s)?.click()
          tap('nav [data-go="Shop"]')
          tap('[data-do="basket"]')
          return {version:document.querySelector('script[type="module"]')?.getAttribute('src'),sync:document.querySelector('#sync')?.innerText,items:document.querySelectorAll('dialog[open] .row').length,available:!!document.querySelector('[data-do="basket"]')}
        })()""")
        print(result)
        return result
    finally:
        call('tabs','close','--tab',tab)
if __name__=='__main__':
    r=verify()
    if not r or not r.get('items') or r.get('sync')!='Synced':raise SystemExit(1)
