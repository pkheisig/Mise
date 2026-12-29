// English names are presentation only. The original label, SKU and URL stay searchable.
const labels={
 'mie':'Dry mie noodles','frozen-spinach':'Frozen spinach','frozen-pepper':'Frozen diced peppers','sunflower':'Sunflower oil','tinned-tomato':'Chopped tomatoes (tin)',
 chicken:'Chicken thigh strips',rice:'Unirice jasmine rice',broccoli:'Broccoli florets',pepper:'Red bell pepper',
 edamame:'Shelled edamame',soy:'Soy sauce',honey:'Mild runny honey',garlic:'Garlic powder',
 yogurt:'Greek-style yogurt 2%',mayo:'Calvé mayonnaise',bang:'Bang bang sauce',lime:'Lime (juice)',
 sesame:'Sesame seeds',spring:'Spring onions',potato:'Baby potatoes',shawarma:'Shawarma seasoning',
 oil:'Olive oil',zucchini:'Zucchini',onion:'Red onions',cucumber:'Cucumber',tomato:'Cherry tomatoes',
 spinach:'Spinach',feta:'Greek feta',cottage:'Cottage cheese',lemon:'Lemon (juice)',oregano:'Oregano',
 udon:'Ready-to-cook udon noodles',wok:'Chinese stir-fry vegetables',ginger:'Organic ginger',
 peanut:'Unsalted peanuts',teriyaki:'Teriyaki sauce',beans:'Black beans',corn:'Sweetcorn',paprika:'Smoked paprika',
 cumin:'Ground cumin',cheddar:'Grated cheddar',bread:'Wholemeal sourdough',ham:'Back ham',
 mozzarella:'Light mozzarella',balsamic:'Balsamic glaze',nuts:'Unsalted mixed nuts',raisins:'Raisins',
 coconut:'Coconut flakes',couscous:'Couscous',carrot:'Carrots',peas:'Garden peas',mushroom:'White mushrooms',
 curry:'Mild curry paste',coconutmilk:'Coconut milk',chickpeas:'Chickpeas',tortilla:'Wholemeal tortilla wraps',
 pesto:'Green pesto',pasta:'Wholewheat fusilli',peanutbutter:'Smooth peanut butter',oats:'Fine rolled oats',
 banana:'Bananas',quark:'Low-fat quark',egg:'Barn eggs M/L',sweetpotato:'Sweet potato',passata:'Tomato passata',
 lentils:'Lentils',avocado:'Avocado',beef:'Ground beef',mixedmince:'Pork & beef mince',pork:'Lean pork steaks',
 pollock:'Pollock fillets',apple:'Elstar apples',cinnamon:'Ground cinnamon',blueberries:'Blueberries',
 wi589124:'Diced chicken thighs',wi626382:'Whole chicken thighs',wi531848:'Whole chicken thighs',
 wi560658:'Light cottage cheese',wi434477:'Bonduelle edamame',wi226367:'Broccoli florets',
 wi177509:'Greek-style yogurt 5%',wi583323:'Lactose-free Greek-style yogurt 5%',wi470852:'Pandan rice',wi199746:'Lucky Label Thai jasmine rice'
}
import products from './public/products.json' with {type:'json'}
import variants from './public/alternatives.json' with {type:'json'}
const listings=new Map([...products,...variants].map(p=>[p.url.split('/')[5],p]))
const terms={
 'scharrel kipdijfilet reepjes':'Chicken thigh strips','kipdijfiletreepjes':'Chicken thigh strips','kipdijfiletblokjes':'Diced chicken thighs',
 'kipdijfilet':'Chicken thighs','kipfiletreepjes':'Chicken breast strips','kipfiletblokjes':'Diced chicken breast',
 'kipfilet':'Chicken breast','reepjes':'strips','blokjes':'cubes','rundergehakt':'Ground beef','half-om-half gehakt':'Pork & beef mince',
 'scharrel':'barn-raised','biologisch':'organic','ongezouten':'unsalted','notenmix':'mixed nuts','zoete aardappel':'sweet potato',
 'olijfolie traditioneel':'Olive oil','olijfolie':'olive oil','paprika rood':'Red bell pepper','volkoren':'wholemeal',
 'havermout':'rolled oats','blauwe bessen':'blueberries','magere kwark':'low-fat quark','broccoliroosjes':'broccoli florets',
 'pindakaas':'peanut butter','bananen':'bananas','komkommer':'cucumber','tomaten':'tomatoes','melk':'milk',
 'spinazie':'spinach','eieren':'eggs','rijst':'rice','kaas':'cheese','yoghurt':'yogurt','kip':'chicken','gehakt':'mince'
}
Object.assign(terms,{
 'gefüllte eier-waffeln':'filled egg waffles','kaiserbroodjes wit nat':'white kaiser rolls','suikervrij':'sugar-free','broodjes':'rolls','kaiserbroodjes':'kaiser rolls','chocoladebroodjes':'chocolate rolls',
 'joghurt':'yogurt','milch':'milk','vollmilch':'whole milk','fettarme milch':'low-fat milk','frische':'fresh','fett':'fat','bio':'organic','eier':'eggs',
 'chiasamen':'chia seeds','haferflocken':'rolled oats','magerquark':'low-fat quark','haferdrink':'oat drink','schinken':'ham','spiralen':'spiral pasta',
 'hähnchenbrustfilet':'chicken breast','hähnchenbrust':'chicken breast','hackfleisch':'minced meat','rinderhackfleisch':'ground beef',
 'schwein':'pork','schweinefleisch':'pork','käse':'cheese','kartoffeln':'potatoes','zwiebeln':'onions','zwiebel':'onion','reis':'rice',
 'nudeln':'noodles','kartoffelsalat':'potato salad','weizenmehl':'wheat flour','honig':'honey','erdnussbutter':'peanut butter',
 'schokolade':'chocolate','ahornsirup':'maple syrup','apfelsaft':'apple juice','äpfel':'apples','erdbeeren':'strawberries','himbeeren':'raspberries',
 'heidelbeeren':'blueberries','brot':'bread','schlagsahne':'whipping cream','wurst':'sausage','tomatensauce':'tomato sauce',
 'groene':'green','rode':'red','sperziebonen':'green beans','aardappelen':'potatoes','aardappels':'potatoes','aardappel':'potato',
 'brood':'bread','meergranen':'multigrain','mager':'lean','magere':'low-fat','volle':'whole','halfvolle':'semi-skimmed','naturel':'plain',
 'halfvolle melk':'semi-skimmed milk','frambozen':'raspberries','aardbeien':'strawberries','appels':'apples','sinaasappels':'oranges',
 'knoflook':'garlic','kipdijfilet blokjes':'diced chicken thighs','gerookte':'smoked','gerookt':'smoked','gegrilde':'grilled','fijn gesneden':'finely sliced',
 'rijstwafels':'rice cakes','ongezoet':'unsweetened','kwark':'quark','zonnebloemolie':'sunflower oil','boter':'butter',
 'zout':'salt','suiker':'sugar','koffie':'coffee','kruiden':'herbs','zalm':'salmon','hamlap':'pork steak','tonijn':'tuna',
 'chocolade':'chocolate','wit':'white','witte':'white','champignons':'mushrooms','noten':'nuts','amandelen':'almonds','wortelen':'carrots',
 'citroen':'lemon','kaneel':'cinnamon','uien':'onions','bosui':'spring onion','zoet':'sweet','zoete':'sweet','pasta saus':'pasta sauce'
})
const pattern=new RegExp('(?<![\\p{L}\\p{N}])('+Object.keys(terms).sort((a,b)=>b.length-a.length).join('|')+')(?![\\p{L}\\p{N}])','giu')
export function englishLabel(name){
 const text=name.replace(/^AH\s+/,'').replace(pattern,s=>terms[s.toLowerCase()])
 return text.charAt(0).toUpperCase()+text.slice(1)
}
export function productName(p){
 const known=listings.get(p.sku||p.url?.split('/')[5])
 if(known&&(!p.id||p.name===known.name))return labels[known.id]
 if(p.english&&typeof p.english==='string')return englishLabel(p.english)
 return p.retailer||!p.id||p.name.startsWith('AH ')?englishLabel(p.name):p.name
}
