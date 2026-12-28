"""Build the separate open retail snapshots. Run in an empty scratch directory."""
import collections, datetime, hashlib, json, re, sys, unicodedata, urllib.request
from pathlib import Path
import duckdb as db

OUT=Path(__file__).resolve().parents[1]/'catalog'
D=OUT/'data'
D.mkdir(exist_ok=True)
db.sql("set threads=4; set memory_limit='1250MB'; set preserve_insertion_order=false")
def fetch():
    repo='https://api.github.com/repos/supermarkt/checkjebon/commits?path=data/supermarkets.json&per_page=1'
    version=json.load(urllib.request.urlopen(repo))[0]
    urllib.request.urlretrieve('https://raw.githubusercontent.com/supermarkt/checkjebon/'+version['sha']+'/data/supermarkets.json','nl.json')
    Path('version.json').write_text(json.dumps({'date':version['commit']['committer']['date'][:10],'commit':version['sha']}))
    urllib.request.urlretrieve('https://huggingface.co/datasets/openfoodfacts/open-prices/resolve/main/prices.parquet','prices.parquet')
    urllib.request.urlretrieve('https://huggingface.co/datasets/openfoodfacts/product-database/resolve/main/food.parquet','full.parquet')
    db.sql("""copy (select code,stores_tags,countries_tags,product_name,brands,product_quantity,product_quantity_unit,quantity,
     list_transform(list_filter(nutriments, lambda x: x.name in ('energy-kcal','carbohydrates','fat','sugars','saturated-fat','salt','fiber','proteins') and x."100g" is not null), lambda x: struct_pack(k:=x.name,v:=round(x."100g",3))) as nutrients
     from 'full.parquet'
     where (list_contains(countries_tags,'en:germany') or list_contains(countries_tags,'en:netherlands')) and len(product_name)>0 and not coalesce(obsolete,false)) to 'foods.parquet' (format parquet,compression zstd)""")

def norm(s):
    return re.sub('[^a-z0-9]','',unicodedata.normalize('NFKD',s.lower()))
chains={
 'nl':{'ah':'Albert Heijn','aldi':'ALDI','dekamarkt':'DekaMarkt','dirk':'Dirk','ekoplaza':'Ekoplaza','hoogvliet':'Hoogvliet','jumbo':'Jumbo','lidl':'Lidl','plus':'PLUS','poiesz':'Poiesz','spar':'SPAR','vomar':'Vomar','picnic':'Picnic','coop':'Coop','nettorama':'Nettorama','trekpleister':'Trekpleister','kruidvat':'Kruidvat','etos':'Etos','action':'Action','makro':'Makro','odin':'Odin'},
 'de':{'aldi':'ALDI','edeka':'EDEKA','rewe':'REWE','lidl':'Lidl','penny':'PENNY','netto':'Netto Marken-Discount','netto-dk':'Netto', 'kaufland':'Kaufland','globus':'Globus','tegut':'tegut','norma':'Norma','famila':'famila','hit':'HIT','denns':'Denns BioMarkt','alnatura':'Alnatura','dm':'dm','rossmann':'Rossmann','nahkauf':'nahkauf','mueller':'Müller','picnic':'Picnic','markant':'Markant','vmarkt':'V-Markt','feneberg':'Feneberg','goasia':'Go Asia','cap':'CAP','metro':'METRO','biocompany':'Bio Company','combi':'Combi'}}
aliases={c:{norm(v):k for k,v in stores.items()} for c,stores in chains.items()}
aliases['nl'].update(ah='ah',albertheijnxl='ah',ahxl='ah',dirkvandenbroek='dirk',aldinord='aldi',sparcity='spar',picnichub='picnic',plusmarkt='plus')
aliases['de'].update(aldinord='aldi',aldisud='aldi',aldisued='aldi',aldisuedde='aldi',edekacenter='edeka',ecenter='edeka',rewecity='rewe',rewemarkt='rewe',rewecenter='rewe',pennymarkt='penny',nettomarkendiscount='netto',nettomd='netto',nettomarken='netto',nettocity='netto',nettomithund='netto-dk',denns='denns',mueller='mueller',dmdrogeriemarkt='dm',dmde='dm')
def chain(c,label):
    key=aliases[c].get(norm(label or ''))
    return c+'-'+key if key else None
def clean(s):
    return ' '.join((s or '').split())[:150]
def pack(label):
    m=re.search(r'(?<![\d.,])(?:(\d{1,2})\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|kilogram|gram|gr|g|ml|milliliter|cl|dl|liter|litre|l|ltr)\b',label.lower())
    if not m:return None
    u=m[3]
    q=float(m[2].replace(',','.'))*int(m[1] or 1)*{'kg':1000,'kilogram':1000,'l':1000,'liter':1000,'ltr':1000,'litre':1000,'cl':10,'dl':100}.get(u,1)
    return round(q*(1 if u in ['kg','kilogram','gram','gr','g'] else -1),2) if 0.01<=q<=50000 else None
def weight(q,u,s):
    try:
        if 0.01<=float(q)<=50000 and u in ['ml','g']:return round(float(q)*(1 if u=='g' else -1),2)
    except (ValueError,TypeError):pass
    return pack(s or '')
def write(path,rows):
    path.write_text(json.dumps(rows,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')
def build():
    meta=json.loads(Path('version.json').read_text())
    out=collections.defaultdict(dict)
    urls={}
    for store in json.loads(Path('nl.json').read_text()):
        key='nl-'+store['n']
        if store['n'] not in chains['nl']:continue
        if not re.fullmatch(r'https://[a-z0-9.-]+/[a-z0-9/-]*',store['u']):raise ValueError('Check listing URL')
        urls[key]=store['u']
        for item in store['d']:
            name=clean(item['n'])
            if not name or not item['l'] or not item['p'] or item['p']<=0:continue
            size=pack(item['s'] or name)
            out[key]['s'+item['l']]=[name,size,item['p'],meta['date'],'',item['l'],[],clean(item['s'])]
    observed=collections.defaultdict(dict)
    for c,shop,code,price,date,name,q,u,label,discount in db.sql("""select lower(location_osm_address_country_code),coalesce(location_osm_brand,location_osm_name),product_code,price,date,product_product_name,product_product_quantity,product_product_quantity_unit,product_quantity,price_is_discounted
      from 'prices.parquet' where product_code is not null and location_osm_address_country_code in ('DE','NL') and currency='EUR' and price>=0.05 and date<=today() and duplicate_of is null order by date,id""").fetchall():
        k=chain(c,shop)
        if k and re.fullmatch(r'\d{8}|\d{12,14}',code):
            observed[code][k]=[clean(name),weight(q,u,label),round(float(price),2),str(date),code,'',[],clean(label),bool(discount)]
    cursor=db.execute("select * from 'foods.parquet'")
    fields=['energy-kcal','proteins','carbohydrates','fat','fiber','sugars','saturated-fat','salt']
    while rows:=cursor.fetchmany(3000):
        for code,tags,countries,names,brand,q,u,label,nutrients in rows:
            if not re.fullmatch(r'\d{8}|\d{12,14}',code or ''):continue
            prices=observed.pop(code,{})
            targets=set(prices)
            for c,tag in [('de','en:germany'),('nl','en:netherlands')]:
                if tag in (countries or []):targets.update(filter(None,(chain(c,t) for t in tags or [])))
            if not targets:continue
            titles={x['lang']:clean(x['text']) for x in names}
            n={x['k']:round(x['v'],3) for x in nutrients or [] if 0<=x['v']<=(1000 if x['k']=='energy-kcal' else 100)}
            values=[n.get(k) for k in fields] if n else []
            for key in targets:
                title=titles.get(key[:2]) or titles.get('main') or prices.get(key,[''])[0]
                if not title:continue
                prefix=(brand or '').split(',')[0].strip()
                if prefix and not re.match(r'^\d{4,5}\s',prefix) and norm(prefix) not in norm(title):title=clean(prefix+' '+title)
                row=prices.get(key,[title,None,None,'',code,'',[],clean(label)])
                row[0]=title;row[1]=row[1] or weight(q,u,label);row[6]=values
                out[key][code]=row
    for prices in observed.values():
        for key,row in prices.items():
            if row[0]:out[key][row[4]]=row
    manifest={}
    for key in sorted(out):
        country,k=key.split('-',1)
        rows=sorted(out[key].values(),key=lambda x:(x[2] is None,x[0].lower(),x[4],x[5]))
        manifest[key]={'name':chains[country][k],'count':len(rows),'priced':sum(r[2]!=None for r in rows),'base':urls.get(key,'')}
        path=D/(key+'.json')
        with path.open('w') as stream:
            stream.write('[\n')
            for i,row in enumerate(rows):
                stream.write(json.dumps(row,ensure_ascii=False,separators=(',',':'),allow_nan=False)+(',\n' if i<len(rows)-1 else '\n'))
            stream.write(']\n')
        manifest[key]['hash']=hashlib.sha256(path.read_bytes()).hexdigest()[:12]
        print(key, len(rows),manifest[key]['priced'])
    for old in D.glob('*.json'):
        if old.stem not in manifest:old.unlink()
    write(OUT/'stores.json',manifest)
    write(OUT/'snapshot.json',{'checkjebon':meta,'built':str(datetime.date.today())})
if __name__=='__main__':
    if '--cached' not in sys.argv:fetch()
    build()
