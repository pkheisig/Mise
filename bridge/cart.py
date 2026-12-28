#!/usr/bin/env python3
"""Conservative AH basket transfer planning through the owner's browse bridge."""
import argparse
import json
import re
import sys
import time
from urllib.parse import urlsplit

import ah_import

MAX_QUANTITY = 99
SKU = re.compile(r'wi[0-9]+\Z')


def _validate(items):
    if not isinstance(items, list):
        raise ValueError('items must be a list')
    seen = set()
    result = []
    for item in items:
        if not isinstance(item, dict):
            raise ValueError('each item must be an object')
        sku, url, target, current = item.get('sku'), item.get('url'), item.get('target'), item.get('current')
        if not isinstance(sku, str) or not SKU.fullmatch(sku) or sku in seen:
            raise ValueError('invalid or duplicate SKU')
        if not isinstance(url, str):
            raise ValueError('invalid product URL')
        try:
            parsed = urlsplit(url)
            port = parsed.port
        except ValueError:
            raise ValueError('invalid product URL') from None
        if (parsed.scheme != 'https' or parsed.netloc != 'www.ah.nl' or port is not None
                or parsed.query or parsed.fragment
                or not re.fullmatch(r'/producten/product/' + re.escape(sku) + r'/[a-zA-Z0-9-]+/?', parsed.path)):
            raise ValueError('invalid product URL')
        if type(target) is not int or not 1 <= target <= MAX_QUANTITY:
            raise ValueError('target must be an integer from 1 to 99')
        if type(current) is not int or not 0 <= current <= MAX_QUANTITY:
            raise ValueError('current must be an integer from 0 to 99')
        seen.add(sku)
        result.append({'sku': sku, 'url': url, 'target': target, 'current': current})
    return result


# Empty baskets need an explicit empty-state message; no product cards alone is
# insufficient evidence that the page has finished loading.
CART_STATE_JS = r'''(() => {const main=document.querySelector('main'); return {url:location.href, title:main?.innerText.slice(0,200), items:[...document.querySelectorAll('[data-testid="myl-lane-product"]')].map(e=>{let a=e.querySelector('a[href*="/producten/product/wi"]'), p=e.querySelector('[id^="current-price-"]'), q=e.querySelector('input[data-testid="quantity-stepper-quantity-input"]'); return {url:a?.href, name:e.querySelector('[data-testid="product-card-text-container"] p')?.textContent?.trim(), quantity:q?.value, price:p?.textContent, image:e.querySelector('img')?.src}}), empty:!!main && /\b(?:je|jouw|uw) winkelmandje is leeg\b/i.test(main.innerText)} })()'''


def _basket(tab):
    raw = ah_import.call('eval', tab, CART_STATE_JS)
    if not isinstance(raw, dict) or raw.get('url', '').rstrip('/') != 'https://www.ah.nl/mijnlijst':
        raise ValueError('basket page identity unavailable')
    try:
        rows = ah_import.parse_cart(raw)
    except ValueError:
        if (raw.get('empty') is True and raw.get('items') == []
                and str(raw.get('title', '')).startswith('Winkelmandje')):
            rows = []
        else:
            raise
    return {row['sku']: row['quantity'] for row in rows}


def _hero(tab, sku, expected, click=False):
    # Check and click in one evaluation so a stale selector cannot target a
    # different product or quantity between validation and the action.
    script = r'''(() => {const sku=SKU, expected=EXPECTED, act=ACTION;
      const path=location.pathname.split('/');
      const heroes=document.querySelectorAll('[data-testid="pdp-hero-basket-actions"]');
      if(location.origin!=='https://www.ah.nl' || path[1]!=='producten' || path[2]!=='product' || path[3]!==sku || heroes.length!==1) return {ok:false};
      const hero=heroes[0], inputs=hero.querySelectorAll('[data-testid="quantity-stepper-quantity-input"]');
      if(inputs.length!==1 || !/^(?:0|[1-9][0-9]?)$/.test(inputs[0].value)) return {ok:false};
      const quantity=Number(inputs[0].value);
      if(!act) return {ok:true, quantity};
      if(quantity!==expected) return {ok:false, quantity};
      const selector=quantity===0 ? '[data-testid="pdp-hero-basket-actions-add-to-cart-button"]' : '[data-testid="quantity-stepper-increase-button"]';
      const buttons=hero.querySelectorAll(selector);
      if(buttons.length!==1 || buttons[0].disabled || buttons[0].getAttribute('aria-disabled')==='true' || !buttons[0].getClientRects().length) return {ok:false, quantity};
      buttons[0].click(); return {ok:true, quantity}; })()'''
    script = script.replace('SKU', json.dumps(sku)).replace('EXPECTED', str(expected)).replace('ACTION', 'true' if click else 'false')
    state = ah_import.call('eval', tab, script)
    if not isinstance(state, dict) or state.get('ok') is not True or type(state.get('quantity')) is not int:
        raise ValueError('product identity, quantity or control is ambiguous')
    return state['quantity']


def transfer(items, confirmed=False):
    """Add no more than the quantities explicitly reviewed by the caller."""
    summary = {'added': [], 'skipped': [], 'failed': []}
    try:
        items = _validate(items)
        if type(confirmed) is not bool:
            raise ValueError('confirmed must be a boolean')
    except ValueError as exc:
        summary['failed'].append({'reason': str(exc)})
        return summary
    if not items:
        return summary
    tabs = []
    def close(tab):
        ah_import.call('tabs', 'close', '--tab', tab)
        tabs.remove(tab)
    try:
        status = ah_import.call('status', '--json')
        if not isinstance(status, dict) or status.get('connected') is not True:
            raise ValueError('browse extension is not connected')
        nav = ah_import.call('navigate', 'https://www.ah.nl/mijnlijst')
        if not isinstance(nav, dict) or nav.get('tab') is None:
            raise ValueError('basket tab unavailable')
        basket_tab = nav['tab']; tabs.append(basket_tab)
        time.sleep(4)
        basket = _basket(basket_tab)
        close(basket_tab)
        for item in items:
            sku, target, reviewed = item['sku'], item['target'], item['current']
            quantity = basket.get(sku, 0)
            record = {'sku': sku, 'target': target, 'current': quantity, 'missing': max(0, target - quantity)}
            if quantity < reviewed:
                record['reason'] = 'basket quantity is below reviewed quantity'
                summary['failed'].append(record)
                break
            if quantity >= target:
                record['reason'] = 'already at or above target'
                summary['skipped'].append(record)
                continue
            if not confirmed:
                record['reason'] = 'dry run; no changes made'
                summary['skipped'].append(record)
                continue
            added = 0
            try:
                nav = ah_import.call('navigate', item['url'])
                if not isinstance(nav, dict) or nav.get('tab') is None or nav['tab'] in tabs:
                    raise ValueError('product tab unavailable')
                product_tab = nav['tab']; tabs.append(product_tab)
                time.sleep(4)
                while quantity < target and added < target - reviewed:
                    # Reload the basket before each action to detect concurrent edits.
                    nav = ah_import.call('navigate', 'https://www.ah.nl/mijnlijst')
                    if not isinstance(nav, dict) or nav.get('tab') is None or nav['tab'] in tabs:
                        raise ValueError('basket verification tab unavailable')
                    verify_tab = nav['tab']; tabs.append(verify_tab)
                    time.sleep(4)
                    basket = _basket(verify_tab)
                    close(verify_tab)
                    observed = basket.get(sku, 0)
                    if observed != quantity or observed < reviewed:
                        raise ValueError('basket changed since last verification')
                    if _hero(product_tab, sku, quantity) != quantity:
                        raise ValueError('product quantity differs from basket')
                    _hero(product_tab, sku, quantity, click=True)
                    for _ in range(8):
                        time.sleep(1)
                        observed = _hero(product_tab, sku, quantity)
                        if observed == quantity + 1:
                            break
                        if observed != quantity:
                            raise ValueError('unexpected product quantity after action')
                    else:
                        raise ValueError('addition could not be verified')
                    quantity += 1; added += 1
                nav = ah_import.call('navigate', 'https://www.ah.nl/mijnlijst')
                if not isinstance(nav, dict) or nav.get('tab') is None or nav['tab'] in tabs:
                    raise ValueError('final basket verification tab unavailable')
                verify_tab = nav['tab']; tabs.append(verify_tab)
                time.sleep(4)
                basket = _basket(verify_tab)
                close(verify_tab)
                close(product_tab)
                if basket.get(sku, 0) != quantity:
                    raise ValueError('final basket quantity does not match')
                record.update(added=added, final=quantity)
                summary['added'].append(record)
            except Exception as exc:
                record.update(added=added, reason=str(exc))
                summary['failed'].append(record)
                break
    except Exception as exc:
        summary['failed'].append({'reason': 'basket unavailable or ambiguous: ' + str(exc)})
    finally:
        for tab in reversed(tabs):
            try:
                ah_import.call('tabs', 'close', '--tab', tab)
            except Exception:
                summary['failed'].append({'reason': 'could not close an opened browser tab'})
    reported = {entry.get('sku') for group in summary.values() for entry in group}
    if summary['failed']:
        for item in items:
            if item['sku'] not in reported:
                summary['skipped'].append({'sku': item['sku'], 'reason': 'transfer stopped before this item'})
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--confirmed', action='store_true')
    args = parser.parse_args()
    try:
        items = json.load(sys.stdin)
        result = transfer(items, confirmed=args.confirmed)
    except (ValueError, OSError) as exc:
        result = {'added': [], 'skipped': [], 'failed': [{'reason': str(exc)}]}
    print(json.dumps(result, ensure_ascii=False))
    return 1 if result['failed'] else 0


if __name__ == '__main__':
    sys.exit(main())
