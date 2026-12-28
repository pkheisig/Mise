import unittest
from ah_import import price, parse_cart

class ImportTests(unittest.TestCase):
    def test_price(self):
        self.assertEqual(price('2\n.\n19'), 2.19)
        self.assertEqual(price('0,89'), 0.89)
        self.assertIsNone(price('unavailable'))
        self.assertIsNone(price("2.242.49"))
    def test_basket(self):
        row={'url':'https://www.ah.nl/producten/product/wi123/example','name':'Example','quantity':'3','price':'2.19','image':'https://static.ah.nl/image'}
        got=parse_cart({'title':'Winkelmandje','items':[row]})
        self.assertEqual((got[0]['sku'],got[0]['quantity'],got[0]['price']),('wi123',3,2.19))
        for bad in ({'title':'Aanmelden','items':[row]}, {'title':'Winkelmandje','items':[]}, {'title':'Winkelmandje','items':[row,row]}):
            with self.assertRaises(ValueError): parse_cart(bad)

if __name__ == '__main__': unittest.main()
