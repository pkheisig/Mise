import io
import json
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

import cart

ITEM = {'sku': 'wi123', 'url': 'https://www.ah.nl/producten/product/wi123/example', 'target': 3, 'current': 2}


class Browser:
    def __init__(self, quantity=2):
        self.quantity = quantity
        self.tabs = {}
        self.actions = 0
        self.fail_increment = False
        self.ambiguous_empty = False
        self.hero_offset = 0

    def __call__(self, *args):
        if args[0] == 'status': return {'connected': True}
        if args[0] == 'navigate':
            tab = len(self.tabs) + 1
            self.tabs[tab] = args[1]
            return {'tab': tab}
        if args[0] == 'tabs': return {'closed': True}
        if args[0] == 'eval':
            if args[2] == cart.CART_STATE_JS:
                rows = [] if self.quantity == 0 else [{'url': ITEM['url'], 'name': 'Example', 'quantity': str(self.quantity), 'price': '1,00'}]
                return {'url': 'https://www.ah.nl/mijnlijst', 'title': 'Winkelmandje', 'items': rows, 'empty': not self.ambiguous_empty and not rows}
            if 'act=true' in args[2]:
                self.actions += 1
                old = self.quantity
                if not self.fail_increment: self.quantity += 1
                return {'ok': True, 'quantity': old}
            return {'ok': True, 'quantity': self.quantity + self.hero_offset}
        raise AssertionError(args)


class CartTests(unittest.TestCase):
    def run_transfer(self, items, confirmed=False, browser=None):
        browser = browser or Browser()
        with patch.object(cart.ah_import, 'call', side_effect=browser) as mock, patch.object(cart.time, 'sleep'):
            result = cart.transfer(items, confirmed)
        return result, mock, browser

    def test_confirmed_adds_and_verifies(self):
        result, mock, browser = self.run_transfer([ITEM], True)
        self.assertEqual(result['added'][0]['added'], 1)
        self.assertFalse(result['failed'])
        self.assertEqual(browser.actions, 1)
        self.assertEqual(sum(c.args[0] == 'tabs' for c in mock.call_args_list), len(browser.tabs))

    def test_dry_run_never_adds(self):
        result, _, browser = self.run_transfer([ITEM])
        self.assertEqual(result['skipped'][0]['missing'], 1)
        self.assertEqual(browser.actions, 0)

    def test_reviewed_quantity_limit_and_never_reduce(self):
        for quantity in (1, 3, 4):
            result, _, browser = self.run_transfer([ITEM], True, Browser(quantity))
            self.assertEqual(browser.actions, 0)
            self.assertTrue(result['failed'] if quantity == 1 else result['skipped'])

    def test_verified_empty_and_ambiguous_empty(self):
        item = {**ITEM, 'current': 0, 'target': 2}
        result, _, browser = self.run_transfer([item], True, Browser(0))
        self.assertEqual(result['added'][0]['added'], 2)
        browser = Browser(0); browser.ambiguous_empty = True
        result, _, browser = self.run_transfer([item], True, browser)
        self.assertTrue(result['failed'])
        self.assertEqual(browser.actions, 0)

    def test_mismatch_and_unverified_increment_stop(self):
        for kind in ('hero_offset', 'fail_increment'):
            browser = Browser(); setattr(browser, kind, True)
            result, _, browser = self.run_transfer([ITEM], True, browser)
            self.assertTrue(result['failed'])
            self.assertLessEqual(browser.actions, 1)

    def test_invalid_inputs_do_not_open_browser(self):
        variants = [[{**ITEM, 'url': 'https://www.ah.nl.evil.test/producten/product/wi123/example'}],
                    [{**ITEM, 'url': 'https://www.ah.nl/producten/product/wi999/example'}],
                    [{**ITEM, 'target': True}], [{**ITEM, 'current': True}],
                    [{k: v for k, v in ITEM.items() if k != 'current'}], [ITEM, ITEM]]
        with patch.object(cart.ah_import, 'call') as mock:
            for items in variants: self.assertTrue(cart.transfer(items)['failed'])
            mock.assert_not_called()

    def test_disconnected_does_not_open_tab(self):
        with patch.object(cart.ah_import, 'call', return_value={'connected': False}) as mock:
            self.assertTrue(cart.transfer([ITEM])['failed'])
            mock.assert_called_once_with('status', '--json')

    def test_cli_invalid_json(self):
        output = io.StringIO()
        with patch('sys.stdin', io.StringIO('{')), patch('sys.argv', ['cart.py']), redirect_stdout(output):
            self.assertEqual(cart.main(), 1)
        self.assertTrue(json.loads(output.getvalue())['failed'])


if __name__ == '__main__': unittest.main()
