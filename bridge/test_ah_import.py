import unittest
from ah_import import price, parse_cart, set_cart

class ImportTests(unittest.TestCase):
    def test_price(self):
        self.assertEqual(price('2\n.\n19'), 2.19)
        self.assertEqual(price('0,89'), 0.89)
        self.assertIsNone(price('unavailable'))
        self.assertIsNone(price("2.242.49"))
    def test_explicit_empty_on_cart_only(self):
        raw=dict(url='https://www.ah.nl/mijnlijst', title='Winkelmandje', empty=True, items=[])
        self.assertEqual(parse_cart(raw), [])
        for change in (dict(url='https://www.ah.nl'),dict(empty=False),dict(guest=True),dict(title='Inloggen')):
            with self.assertRaises(ValueError): parse_cart({**raw, **change})

    def test_week_follows_only_the_same_cart(self):
        data={}
        cart=[dict(sku='wi1',quantity=2),dict(sku='wi2',quantity=1)]
        set_cart(data,cart,'2026-12-28','2027-01-04')
        set_cart(data,cart[::-1],'2026-12-29')
        self.assertEqual(data['cartWeek'],'2027-01-04')
        set_cart(data,cart[:1],'2026-12-29')
        self.assertNotIn('cartWeek',data)
        set_cart(data,cart,'2026-12-29','2027-01-11')
        set_cart(data,[],'2026-12-30')
        self.assertNotIn('cartWeek',data)

    def test_basket(self):
        row={'url':'https://www.ah.nl/producten/product/wi123/example','name':'Example','quantity':'3','price':'2.19','image':'https://static.ah.nl/image'}
        got=parse_cart({'title':'Winkelmandje','items':[row]})
        self.assertEqual((got[0]['sku'],got[0]['quantity'],got[0]['price']),('wi123',3,2.19))
        for bad in ({'title':'Aanmelden','items':[row]}, {'title':'Winkelmandje','items':[]}, {'title':'Winkelmandje','items':[row,row]}):
            with self.assertRaises(ValueError): parse_cart(bad)

if __name__ == '__main__': unittest.main()
