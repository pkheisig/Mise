# Retailer snapshots

Mise uses a separate file for each country and chain. Only the selected file is downloaded. Saved products live in the kitchen and keep their chosen price and nutrients when the public files change.

* [Checkjebon](https://github.com/supermarkt/checkjebon) supplies Dutch listings, pack descriptions, links and prices. The date is the publication date of the dataset. Individual shops may have updated earlier. Some listings are non-food. Dutch Lidl links go to Boodschaapje.
* [Open Food Facts](https://huggingface.co/datasets/openfoodfacts/product-database) supplies barcode records and per-100 g or ml nutrients. The distributor tags and country tags are independent. A match suggests a possible listing and does not establish local availability.
* [Open Prices](https://huggingface.co/datasets/openfoodfacts/open-prices) supplies the latest observed euro pack price for a barcode at a chain in that country. Discounts are flagged. An observation can be old, regional or promotional. Receipt images, contributor information and individual branch addresses are excluded.

The combined database is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [credits and licence notices](sources.txt). The catalog is independent of the application code.

## Format

The store manifest lists the store label, country-prefixed ID, number of listings, number with a price, link prefix and content hash. German ALDI groups Nord and Süd. The Dutch and German chains have separate IDs. Each row represents a listing, so a product may appear multiple times across chains or sources. A retailer link and a barcode record are kept separate unless the source identifies the same listing. Names alone cannot establish that two packs are identical.

Rows contain name, signed quantity (positive grams, negative millilitres), euro price, date, barcode, listing path, nutrients, original quantity label and optional offer flag. Nutrients are kcal, protein, carbs, fat, fibre, sugars, saturated fat and salt in that order. Missing quantities, prices and nutrients are unknown. Check the original label and usable weight, especially for variable-weight items, multipacks and drained foods.

## Refresh

Use Python 3.13 with DuckDB 2.0.1 and a new scratch directory outside the repository. Run `python3 /path/to/Mise/tools/catalog.py` from that directory. Allow space for the full Open Food Facts Parquet download (about 8 GB) plus temporary files. Use `--cached` to rebuild from the downloaded Dutch data, version file, price data and filtered foods. Keep the raw files private and outside version control.

Review the output in this directory, then run `npm test` and `npm run build` in the repository. The build hashes each store file. The service worker skips the retailer data during installation. A refresh takes effect with a new deployment.

Run `python3 tools/catalog_photos.py /path/to/full.parquet` with PyArrow after rebuilding. Optional row fields 9 and 10 hold the selected front photo language and revision, and an English name from the same barcode. Images load from Open Food Facts on demand. See the [credits](sources.txt).
