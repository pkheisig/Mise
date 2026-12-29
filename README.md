# Mise

Installable personal meal planner at https://mise-kitchen.pkheisig.workers.dev/

Open the app and use Settings → Sync devices to pair devices. Save a private link before clearing browser storage. Each new browser starts with a random kitchen key. The QR code and link grant full access to the matching kitchen. No email account, key recovery service or end-to-end encryption is provided. Default recipes and product references are public. Personal changes and diary entries sync to a separate SQLite Durable Object per private key. The client stores a copy in IndexedDB and reconnects when the tab is visible or comes online. Simultaneous changes to a record can be reviewed from the sync menu. Exported JSON contains personal data and excludes the private link.

## Kitchen

Drag a recipe from the desktop grid or list to a weekday, or press + on any device. Choose individual dates or add a batch in one step. The three-day and four-day shortcuts on + cover Friday–Sunday and Monday–Thursday. Dropping onto a day anchors the range there when possible. Check the dates on the button before adding. Replace removes the other meals of that type on the selected dates. Undo restores the previous plan unless someone has edited it since.

The preview shows the change in your remaining basket. Same packs means all ingredients for those portions fit after allocating the rest of the week, with pantry and basket quantities included. Open the basket in the sidebar to review packs before transfer. Add or swap from Plan to browse the same photos, filters and ranking for a particular day. A planned meal opens with its own portions and logs to that day. Sync is under Settings.

Recipes scale from one portion. Nutrition uses ingredient weights before cooking, ready-to-eat udon and drained canned foods. The shopping list pools the selected week by product, subtracts the manually entered stock, then rounds up. New stock edits apply to that week. Carry over previews leftover amounts for the following week. You can edit these before confirming. Checking a purchase only changes the amount remaining. Diary entries preserve nutrition when recipes are later edited.

New kitchens start with the Classic week. Existing kitchens keep their plans. Selecting a preset asks before replacing meals or basket edits. Diary can log one meal or the remaining planned portions, including partially logged dishes. The shopping estimate uses saved pack prices and excludes delivery and promotions. Direct links go to AH product pages. AH may decline server lookups. New product accepts pasted label text or manual values. Check the units, pack yield and price when importing. The app does not access order history or check out. Reviewed basket additions run through the paired Mac. Photo prompt copies instructions for an image generator. Change photo accepts a local file.

## Supermarkets

In Products, switch from My products to a retailer in the Netherlands or Germany. Search by name, brand or barcode and keep the query when switching stores. Sort by pack or unit price. Complete packs have a price, weight or volume, calories, protein, carbs and fat. Dates show when a price was recorded or a source snapshot was published. The catalogs are partial and do not show live stock.

Filter by With photo to see known images. The app caches photos by URL across releases. Browser storage eviction or clearing app data can remove them. Saved kitchen staples use English names. Retailer data uses available English titles and a food glossary, with original labels searchable. Some listings only have a local-language label.

Open a result, verify the quantity and price, then save it for use in recipes and shopping. When nutrition is missing, enter the label values or choose a generic match and use Estimate missing macros. Only products with a valid Albert Heijn link can be sent to the AH basket. Other purchases stay on the shopping list.

MCP clients can use `list_retailers`, `search_retailer` and `save_product`. See [catalog sources, licensing and refresh instructions](catalog/README.md).

## Data

Each AH product includes its source page and date. Edible weights for produce and juice are approximate. Nutrients are generic estimates from Japan’s food composition tables for udon, the Norwegian Food Composition Table for quark and otherwise USDA FoodData Central SR Legacy (April 2018), https://fdc.nal.usda.gov/download-datasets/. Missing values remain unknown. Generic matches do not adjust for cooking losses. Recipes use original instructions with composition ideas from https://prepmymeal.com/products/susskartoffel-hahnchen-bowl-1 and other chicken bowls. The food images are generated illustrations. Meat and fish temperatures follow [FoodSafety.gov](https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures). See https://www.voedingscentrum.nl/nl/thema/5xveilig/Kliekjes.aspx for storage guidance.

## Build and verification

Use Node 24 and npm ci. npm test runs the calculation and data checks. npm run build produces the static assets. Run npx wrangler dev for an isolated development Worker. npm run deploy updates the named Cloudflare Worker and retains its Durable Objects. The core app needs no local server. The optional Mac basket bridge and MCP image attachments are described below.

Run MISE_WEEK_RUNS=3 python3 tools/week_check.py against a local Worker on port 8894 to time the desktop planner through basket review with synthetic kitchens. Each drag, click or field edit counts as one action. Times measure browser automation, excluding human reading and decision time.

After deployment, node tools/verify.mjs compares the public build to dist and exercises isolated sync records. python3 tools/check.py uses Python Playwright and Chrome against the live build. It creates ephemeral browser contexts and writes QA images under ~/.codex/runtime/pantry-check. Both test tools use independent random kitchen keys. The service worker caches the app and recipe photos after installation. AH thumbnails require network access.

## Android

[Download Mise](https://mise-kitchen.pkheisig.workers.dev/android/mise.apk) for Android 8 or later. The signed app opens the Cloudflare kitchen in Android WebView. Allow the first sync to finish while online. The web app and installed APK have separate local storage. To use the same kitchen, copy its private link from Sync devices and paste it into Join kitchen in the Android app.

Android 1.6 opens the latest web build through `/open` on the same origin. It keeps the kitchen and offline storage intact. If Settings offers **Reload Mise**, the web app changed. If an older app still shows an empty planner, install the signed APK above over the existing installation. Keep your app data. Run `python3 tools/update_check.py` against a local release build to check recovery, retry and sync.

The app checks for native updates at launch, on returning to the foreground and from Settings. Tap Update to download the APK from Cloudflare. If Android asks, allow installs from Mise and confirm the update. Mise verifies the SHA-256 digest, application ID, higher version code and installed signing certificate before giving the file to Android's package installer. The app requests a restart for a user-initiated update. If Android blocks automatic reopening, tap the update notification or open Mise from the launcher. Allowing notifications is optional. Recipes and web features update independently of the APK.

### Publishing

Use JDK 21, Android SDK 36 with build tools 36.0.0, and a private PKCS12 keystore with alias `mise`. Set `ANDROID_HOME` to the SDK root and `MISE_KEYS` to a private directory containing `mise.p12` and a one-line `pass` file. The default is `~/.config/mise/android`. Keep a secure backup of the original signing key. A new key cannot update existing installs.

For native changes increment `android/version` and run `android/build.sh`. It signs and verifies the APK, then writes it and the manifest to `~/.local/share/mise/android` or `MISE_APK_OUT`. Run `npm run deploy` from the published commit. Deployments reuse this signed release for web-only changes and fail if it is missing or inconsistent. Run `node tools/verify.mjs` to verify the live app and APK. The ordinary web development build works without a signing key.


## Planner and cooking

Build a week searches the recipe library for two lunches and two dinners in four-day and three-day batches, plus breakfast and a snack. Mains can use chicken, minced beef, mixed beef and pork, lean pork or frozen Alaska pollock. The automatic planner caps the new meat and fish choices at €2 per portion. Excluding either pork or beef also excludes mixed mince. It weighs checkout cost after stock, the daily protein and energy ranges, meal variety and preferences. A budget shortfall is shown before accepting. Adjust portions before accepting. A lock keeps the dish and its portion size in the next suggestion. The MCP tools generate_week and schedule_recipe also support lockedPortions and batch cost previews respectively. Pack options compares available sizes for chicken, rice, broccoli and edamame. These are suggestions. A different pack can be selected in the recipe editor.

**Budget recipes** use separate IDs and keep original meals, ratings and saved menus intact. Choose € Budget in Recipes or switch versions inside a dish. The two prices are for one portion. The photo illustrates the original dish. Quantities, steps, macros and the shopping list follow the selected version. At a saved weekly budget below €100, Recipes initially shows budget versions if enabled. Saved includes both.

**Build a week** compares plans made with the original and budget recipes. Disable Include budget recipes to search only originals. Locked dishes retain their exact versions and quantities. If the estimate exceeds the cap, the planner shows the excess before you decide. Prices use the kitchen’s catalog, overrides and synced prices. Delivery fees are excluded. Changing the budget does not rewrite a plan.

**Plan → Menus → Budget week** is a fixed 28-meal preset. At the bundled prices with an empty pantry, packs cost €68.90. For MCP use preset `value` with `set_week_plan`. The older `budget` preset still returns Classic week. `search_recipes`, `suggest_meals` and `generate_week` accept `useValue`.

**Prioritize fewer leftovers** ranks combinations by the estimated value left in newly purchased packs, with extra weight for fresh ingredients. Budget and daily nutrition still come first. Expand the pack value in the proposed week to see the amounts. Estimates assume ingredients are used as planned.

**Use leftovers** in Shop or the Plan recipe picker reserves the week’s other meals first. Choose an ingredient and portion count to see what fits. Open a dish for the exact quantities, additional packs and projected basket. A swap compares against the original basket. Check stock flags a shortage when a product is skipped or capped.

**Menus** in Plan and the desktop Recipes sidebar saves the seven days, including empty days and portion counts. A saved menu uses current recipes, prices and the destination week’s pantry. Applying it replaces that week’s meals and resets overrides on the old and new ingredients. Unrelated basket extras stay. Menus sync across paired devices. MCP clients can use `list_menus`, `manage_menu`, `set_week_plan` with `menuId`, `suggest_meals` and `generate_week` with `usePacks`.

**Pairs well with** offers up to three dishes when you open a recipe. The **Pairs well** sort uses the current week, leaving out the meal being swapped. It is the initial order in the planner picker when there are other meals and no custom default sort. The ranking considers shared chicken, exact base products, other ingredients, prep time, pan steps, ratings, favourites, price and the balance score. It uses ingredients as a rough guide to flavour, varies close matches and respects planner exclusions. MCP `suggest_meals` accepts `pairWith` (recipe ID) or `pairWeek` (boolean). Without either, the tool retains its leftovers ranking.

**One chicken prep** in Build a week or Settings limits lunches and dinners to compatible chicken strip recipes. In Plan → Cook, choose Poach together or Air-fry in batches. With multiple compatible dishes, Cook suggests poaching. Edit the portions before starting. Check each load before marking the chicken cooked. Enter the total cooked weight for a per-dish split in grams, or divide by the percentages. The split uses each dish’s raw chicken weight. The recipes, shopping list and nutrition stay unchanged. Edited steps or ingredients, other proteins and single recipe instructions stay separate.

MCP supports `batchChicken` in `generate_week` and `update_preferences` under `generator`. Use `manage_cook_session` with `action: "start"` and `chickenMethod` set to `pot`, `air` or `separate`. Once the cook confirms all loads have reached temperature, use `action: "complete_chicken"` with optional `cookedGrams`. The board returns the split and which dishes are waiting for chicken.

See [poultry and reheating temperatures](https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures), [safe storage](https://www.voedingscentrum.nl/nl/veilig-eten-voedselinfectie-voorkomen/veilig-bewaren.aspx) and [rice storage](https://www.gov.uk/government/publications/home-food-fact-checker/home-food-fact-checker).

Cook lets you choose recipes and batch sizes. It tracks the air fryer, microwave, rice cooker, pan and pot from the recipe wording. For matching first steps it shows the dry weights to cook together. Timers use the lower end of a stated range as a prompt to check progress. A cooking session can be resumed from Plan on paired devices.

## Optional imports

Scan a barcode, choose an image or enter the code in Products. The scanner loads on demand. Product lookup uses [Open Food Facts](https://world.openfoodfacts.org/) under ODbL. Confirm the label and enter the pack price. The editor accepts photo uploads. A connected chat can supply generated images through MCP. No image generation API or provider credentials are needed in Mise.

## Mac basket bridge

The Mac job requires a signed-in AH browser and the connected browse extension. Only the user's own Chrome session reads the cart. The bridge sends a dated basket snapshot and available pack prices to the paired kitchen on Cloudflare. It does not submit orders or change the basket. The snapshot is visible to anyone with the kitchen's private link. Remaining deducts exact matching SKU counts in the snapshot week. An unavailable or empty basket preserves the previous dated snapshot. A failed price lookup preserves the last price. Manual product edits take precedence.

For a new Mac with the same browse CLI, first open the intended kitchen in Chrome. Run python3 bridge/ah_import.py to capture available data. Partial price coverage returns a nonzero exit status even if the basket was read. Run python3 bridge/sync_ah.py --pin --publish to pin the current kitchen and upload the snapshot. Run python3 bridge/verify_ah.py to verify it. Local files in ~/.config/mise are private. The pin prevents publishing to a different kitchen when Chrome changes kitchens.

The installer python3 bridge/install.py copies the reader and catalog to ~/.local/share/mise and creates the com.pkheisig.mise-ah LaunchAgent for 07:15 local time. No server runs between imports. Stop the job with launchctl bootout gui/$(id -u)/com.pkheisig.mise-ah and remove its plist from ~/Library/LaunchAgents to disable it permanently.

## Additional checks

npm test includes sync, planner, barcode, cooking and basket parser tests. npm run bench measures synthetic sync payloads and local operations. python3 tools/features.py exercises the mobile and desktop features with a real barcode image and a photo upload. Use MISE_URL to point either browser suite at a local Worker. The smoke tests never use the owner's browser profile.

## Finding meals

The library has 116 illustrated meals. Recipe search matches all words across the dish and its ingredients. Include selects every requested ingredient, including alternate pack sizes. Avoid removes dishes containing those ingredients. Start with Filters or use the sort button for each tracked nutrient, price, protein per euro, rating, time or the balance score. Complete nutrient values sort before partial values. A dash means unknown. The score is a kitchen preference, not clinical advice. Open Balance score for the formula. Per-portion and batch values are under Vitamins, minerals & macros. The original source matches are available in Sources. Unmatched ingredients remain distinct from zeros.

Settings stores theme on the device. Planner preferences, grid or list layout, default order, pack suggestions and recipe ratings sync with the kitchen. Use the stars on a recipe to rate it. Weekly generation considers favourites and ratings as well as time, food preferences, price and nutrition.

## Basket

Shop → Send to AH pools whole packs for the selected week. Set the desired pack totals, uncheck purchases or tick Usually have to skip a staple by default. Search to add other products. Lower-priced alternatives are offered when saved or refreshed prices support them. The estimates cannot guarantee live promotion eligibility. Accepting a new week resets that week's quantity overrides. Reset also clears ad hoc additions. Staples and pantry amounts are separate. The AH snapshot remains read-only in Mise. On the web, Add to AH followed by confirmation queues a request for the connected Mac. Unlinked products must be purchased separately.

On Android 1.4 or newer, tap Review at AH, sign in on the AH page with the account you use in the AH app, then tap Add to AH. This uses a separate AH browser view on your phone. Leave it open until verification finishes. It checks each selected SKU, skips packs already there and stops on a mismatch. Done returns verified quantities to Mise. Refresh the AH app to check the basket. No order is placed. The Android path works without the Mac.

The Mac checks for confirmed requests every 30 seconds. Unclaimed requests expire after three minutes. The processor uses the connected Chrome profile to check the current basket and the exact product on each page. It can only add the reviewed missing amounts. Nothing is removed or checked out. If a quantity disagrees or a page is unavailable, the run stops. Check AH for any partial additions before retrying. Keep the paired kitchen and Chrome profile private. Anyone with the kitchen's full pairing link can confirm a transfer.

## MCP

Mise exposes Streamable HTTP at https://mise-kitchen.pkheisig.workers.dev/mcp. For a client supporting a custom Authorization header, open Settings → MCP connections. Create a read-only or read-and-edit token, then save it as a private Bearer credential in the client. Never put the token in a prompt, URL or shared document. Revoke a grant from the same menu. OAuth-only clients need a compatible adapter.

The Mac setup uses python3 bridge/connect.py after confirming the paired kitchen with bridge/verify_ah.py. Run python3 bridge/install_chat.py to install the stdio client and transfer processor. The two grants are separate. The stdio client runs with python3 -B ~/.local/share/mise/bridge/client.py and reads its credential from the owner's private settings. The com.pkheisig.mise-cart LaunchAgent runs the same client with --claim and the narrower transfer grant. Revoking the T3 grant does not stop the cart agent. To uninstall the cart agent, boot it out with launchctl and remove its plist, separately from the daily refresh job.

Use kitchen_status for a revision and tools/list to discover the current operations. Calls that edit kitchen records preview changes by default. Require a matching revision and apply=true to commit. A stale revision must be refreshed. The chat can create a Mise basket draft. It cannot confirm transfers, grant access or check out. The Mac client can attach generated images under the owner's Codex generated images folder. The HTTP tool accepts small JPEG data URIs. The server does not call an AI provider.

Run node tools/mcp.mjs with MISE_URL set to a local Worker or leave it unset for an isolated live kitchen. The test claims a synthetic request on an isolated grant, never through the Mac. python3 tools/expanded.py checks the UI with ephemeral credentials. Python browser tests require Playwright and Chrome.
