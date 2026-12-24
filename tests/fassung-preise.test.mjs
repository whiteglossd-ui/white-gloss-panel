// Codex-Befund P1 zu PR #125: Was Lars unter „Webseite & Preise“ veröffentlicht, gilt auch für neue Angebote und Aufträge im Panel.
// Reihenfolge: eigener Preis unter „Dienstleistungen“, dann die veröffentlichte Fassung, dann die eingebauten Werte.
// Bestehende Aufträge bleiben unverändert. Ohne veröffentlichte Fassung bleibt alles genau wie bisher.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {publishedCatalog} from '../server/fassung-preise.mjs';
import {readServicePrices,setting} from '../src/worker.mjs';
import {assessmentSeed} from '../src/assessment.mjs';
import {catalogIdFor,catalogQuote,websiteServicePrices} from '../src/catalog.mjs';
import {workshopBook,workshopPriceProposal} from '../src/workshop-pricing.mjs';
import {datenkernSeedRows} from '../src/datenkern.mjs';
import {PRICE_MODEL_V10,quoteV10} from '../src/price-engine-v10.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
const NINE=['alpirsbach','dornstetten','empfingen','freudenstadt','horb-am-neckar','lossburg','schopfloch','sulz-am-neckar','voehringen'];
const pickup={places:datenkernSeedRows().filter(row=>row.table==='dk_places').map(({values})=>({id:values.id,name:values.name,pickupMode:values.pickup_mode,postalCodes:[],aliases:[],unconfirmedAliases:[]})),
  minInteriorOrderEur:200,otherwise:'nach_pruefung'};
const release=(change=()=>{},places=pickup)=>{const priceModel=structuredClone(PRICE_MODEL_V10);change(priceModel);return {revision:3,publishedAt:'2026-12-23T08:00:00.000Z',priceModel,pickup:places,content:{}};};

test('Übersetzung: Die V10-Startwerte ergeben genau den eingebauten Katalog',()=>{
  const catalog=publishedCatalog(release());
  assert.deepEqual(Object.keys(catalog.prices).sort(),['alcantara','basis','cabrio','cabrio-reinigung','dachhimmel','felgen','glas','highend','keramik','kunststoff','leder','leder-farbe','leder-repair','motor','ozon','premium','stoff-loch','tierhaar']);
  for(const [id,cents] of Object.entries(catalog.prices))assert.equal(cents,websiteServicePrices[id],id);
  assert.deepEqual(catalog.rules.factors,{kompakt:100,suv:125,transporter:155});
  assert.deepEqual(catalog.rules.places.filter(place=>place.free).map(place=>place.slug).sort(),NINE);
  assert.equal(catalog.rules.minInteriorEur,200);
  assert.equal(catalog.revision,3);
  assert.equal(catalog.notes.length,1,'nur der Hinweis auf den gemeinsamen Höchstbetrag');assert.match(catalog.notes[0],/Höchstbetrag 190 €/);
  // Ohne und mit Fassung derselbe Preis, solange nichts geändert ist.
  const selection={packageId:'premium',classId:'transporter',extraIds:['ozon','tierhaar'],delivery:'Abholung',citySlug:'lossburg'};
  assert.deepEqual(catalogQuote(selection,catalog.prices,catalog.rules),catalogQuote(selection));
});

test('Gleicher Preis wie die Preis-Engine: jedes Paket, jede Klasse, jede Kombination der Extras, auch mit geänderten Werten',()=>{
  const changed=release(model=>{
    model.packages.classic.basePriceEur=187;model.packages.signature.basePriceEur=401;model.packages.ceramic.basePriceEur=653;model.packages.high_end.basePriceEur=1231;
    model.vehicleClasses.kompakt.factorPercent=104;model.vehicleClasses.mittelklasse.factorPercent=133;model.vehicleClasses.van_transporter.factorPercent=161;
    model.extras.dachhimmel.stages.flecken=72;model.extras.geruch.stages.deutlich=57;model.extras.tierhaare.stages.mittel=53;
    model.extras.lederpflege.priceEur=141;model.extras.alcantara.priceEur=103;model.extras.felgen_ceramic.priceEur=127;
  });
  const stage={tierhaare:'mittel',geruch:'deutlich',dachhimmel:'flecken'};
  let checked=0;
  for(const [name,current] of Object.entries({start:release(),geaendert:changed})){
    const {prices,rules}=publishedCatalog(current);
    for(const pkg of ['classic','signature','ceramic','high_end'])for(const klass of ['kompakt','mittelklasse','van_transporter']){
      const ids=['tierhaare','geruch','dachhimmel','lederpflege','alcantara','felgen_ceramic'];
      for(let mask=0;mask<2**ids.length;mask++){
        const chosen=ids.filter((_id,index)=>mask&2**index);
        const engine=quoteV10({package:pkg,vehicleClass:klass,extras:Object.fromEntries(chosen.map(id=>[id,stage[id]??true]))},current.priceModel);
        const panel=catalogQuote({packageId:catalogIdFor('packages',pkg),classId:catalogIdFor('classes',klass),extraIds:chosen.map(id=>catalogIdFor('extras',id)),delivery:'Kunde bringt'},prices,rules);
        assert.equal(panel.totalCents,engine.totalEur*100,[name,pkg,klass,...chosen].join(' '));checked++;
      }
    }
  }
  assert.equal(checked,2*4*3*64);
});

test('Was der Katalog nicht abbildet, steht als Hinweis da und rechnet nie still falsch',()=>{
  const inspection=publishedCatalog(release(model=>{model.vehicleClasses.van_transporter.priceMode='inspection';model.vehicleClasses.van_transporter.factorPercent=null;}));
  assert.deepEqual(inspection.rules.factors,{kompakt:100,suv:125},'ohne Faktor gilt der eingebaute');
  assert.match(inspection.notes.join(' '),/Transporter.*155 %/);
  const gone=publishedCatalog(release(model=>{delete model.packages.signature;delete model.extras.alcantara;model.noPriceRules=[];model.maxAmountGroups=[];}));
  assert.ok(!Object.hasOwn(gone.prices,'premium')&&!Object.hasOwn(gone.prices,'alcantara'),'nicht veröffentlicht: eingebauter Preis');
  assert.match(gone.notes.join(' '),/Alcantara.*Dachhimmel/,'geänderte Höchstbetrag-Regel');
  const included=publishedCatalog(release(model=>{delete model.extras.lederpflege.includedIn;}));
  assert.deepEqual(included.rules.included.leder,[],'geänderte Regel „enthalten in“ gilt im Panel sofort');
  assert.equal(catalogQuote({packageId:'highend',classId:'kompakt',extraIds:['leder'],delivery:'Kunde bringt'},included.prices,included.rules).totalCents,134900,'1.199 + 150 = 1.349');
  // „kleinwagen“ und „kompakt“ sind im Katalog eine Klasse; es zählt der Faktor von „kompakt“.
  const small=publishedCatalog(release(model=>{model.vehicleClasses.kleinwagen.factorPercent=90;}));
  assert.equal(small.rules.factors.kompakt,100);assert.match(small.notes.join(' '),/Kleinwagen.*90 %/);
});

function login(env){
  const raw='c'.repeat(64);
  env.DB.sql.prepare('INSERT OR REPLACE INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),owner,Date.now()+3600000,Date.now());
  return '__Host-wg-session='+raw;
}
function environment(extra={}){
  return {PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),
    BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('shell')},...extra};
}
async function panel(t,extra={},env=environment(extra)){
  t.after(()=>{try{env.DB.close();}catch{/* schon geschlossen */}});
  const app=await createApplication(env),cookie=login(env);
  const call=async(path,body,{method=body===undefined?'GET':'POST',signedIn=true,headers={}}={})=>{
    const text=body===undefined?undefined:JSON.stringify(body);
    const response=await app.fetch(new Request(origin+path,{method,headers:{origin,...(signedIn?{cookie}:{}),...(text===undefined?{}:{'content-type':'application/json','content-length':String(Buffer.byteLength(text))}),...headers},body:text}));
    const raw=await response.text();let data;try{data=JSON.parse(raw);}catch{data={text:raw};}
    return {status:response.status,body:data};
  };
  const ok=async(...args)=>{const result=await call(...args);assert.ok(result.status<300,args[0]+': '+result.status+' '+JSON.stringify(result.body).slice(0,300));return result.body;};
  const change=async(table,id,changes)=>{
    const row=(await ok('/api/datenkern/eintraege/'+table)).find(item=>item.id===id);
    return ok('/api/datenkern/eintraege/'+table+'/'+id,{version:row.version,changes},{method:'PATCH'});
  };
  const publish=async()=>{
    const check=await ok('/api/datenkern/freigabe-pruefung');
    return ok('/api/datenkern/veroeffentlichen',{expectedRevision:check.basisFreigabe,pruefsumme:check.pruefsumme,note:'Test',bestaetigt:check.abweichungen.map(item=>item.code)});
  };
  const create=(selection={},source={})=>ok('/api/create',{synthetic:true,source:{name:'Synthetischer Test',...source},selection:{packageId:'basis',classId:'suv',extraIds:[],delivery:'Kunde bringt',...selection}});
  return {env,app,call,ok,change,publish,create};
}
/** Neue Werte: Classic 189 €, Größenfaktor SUV/Limousine 130 %, Geruch 59 €; Nagold kostenlos, Alpirsbach nicht mehr. */
async function newPrices(p){
  await p.change('dk_packages','classic',{base_price_eur:189});
  await p.change('dk_vehicle_classes','mittelklasse',{factor_percent:130});
  await p.change('dk_price_rules','extra:geruch:deutlich',{amount_eur:59});
  await p.change('dk_places','alpirsbach',{pickup_mode:'nach_pruefung'});
  await p.ok('/api/datenkern/eintraege/dk_places',{values:{id:'nagold',name:'Nagold',pickup_mode:'kostenlos',postal_codes:['72202'],aliases:[],unconfirmed_aliases:[],status:'aktiv'}});
  return p.publish();
}

test('Ohne veröffentlichte Fassung und mit Notschalter „aus“ bleibt die Antwort genau wie bisher',async t=>{
  for(const extra of [{},{PANEL_DATENKERN_ENABLED:'false'}]){
    const p=await panel(t,extra),state=await p.ok('/api/state');
    assert.deepEqual(state.servicePrices,{version:0,prices:{},updatedAt:state.servicePrices.updatedAt});
    assert.equal((await p.create()).source.amountCents,20900,'169 × 1,25 = 211,25 → 209');
  }
});

test('Veröffentlichte Preise, Größenfaktoren und Orte gelten sofort für neue Aufträge; alte bleiben unverändert',async t=>{
  const p=await panel(t);
  const before=await p.create({extraIds:['ozon']});assert.equal(before.source.amountCents,25900,'209 + 50 = 259');
  const stored=await p.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(before.id).first();
  const revisions=async()=>(await p.ok('/api/panel/changes')).groups.state;
  await p.change('dk_packages','classic',{base_price_eur:189});
  assert.equal((await p.create()).source.amountCents,20900,'Entwurf und Arbeitsstand zählen nicht');
  const known=await revisions();
  await newPrices(p);
  assert.ok(await revisions()>known,'andere Geräte laden die neuen Preise nach');

  const {servicePrices}=await p.ok('/api/state');
  assert.equal(servicePrices.prices.basis,18900);assert.equal(servicePrices.prices.ozon,5900);assert.equal(servicePrices.prices.keramik,59900);
  assert.deepEqual(servicePrices.own,{});assert.equal(servicePrices.published.basis,18900);assert.equal(servicePrices.revision,1);
  assert.deepEqual(servicePrices.rules.factors,{kompakt:100,suv:130,transporter:155});

  assert.equal((await p.create({extraIds:['ozon']})).source.amountCents,30900,'249 + 59 = 308 → 309');
  const free=await p.create({packageId:'premium',delivery:'Abholung',citySlug:'nagold'});
  assert.equal(free.source.catalogQuote.pickupCents,0);assert.equal(free.source.city,'Nagold');
  const paid=await p.create({packageId:'premium',delivery:'Abholung',citySlug:'alpirsbach'});
  assert.equal(paid.source.catalogQuote.pickupCents,null);assert.equal(paid.source.pickupOnRequest,true);
  assert.deepEqual(await p.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(before.id).first(),stored,'bestehender Auftrag');
});

test('Vor-Ort-Buchung rechnet mit den veröffentlichten Preisen',async t=>{
  const p=await panel(t);await newPrices(p);
  const o=await p.ok('/api/onsite',{synthetic:true,source:{name:'Vor Ort'},selection:{packageId:'basis',classId:'suv',extraIds:['ozon'],delivery:'Kunde bringt'},
    assessment:{lines:[]},acceptance:{release:true,releaseReason:'Test ohne Unterschrift'},appointment:{skip:true}});
  assert.equal(o.source.amountCents,30900);
});

test('Eigener Preis unter „Dienstleistungen“ geht vor; ohne ihn gilt wieder die Fassung; Rückgängig stellt alte Preise her',async t=>{
  const p=await panel(t);await p.publish();await newPrices(p);
  const saved=await p.ok('/api/service-prices',{version:0,prices:{basis:19900}});
  assert.equal(saved.prices.basis,19900);assert.equal(saved.prices.ozon,5900);assert.deepEqual(saved.own,{basis:19900});assert.equal(saved.published.basis,18900);
  assert.equal((await p.create({classId:'kompakt'})).source.amountCents,19900);
  assert.equal((await p.ok('/api/service-prices',{version:1,prices:{}})).prices.basis,18900);
  assert.equal((await p.create({classId:'kompakt'})).source.amountCents,18900);

  const check=await p.ok('/api/datenkern/freigabe-pruefung?freigabe=1');
  await p.ok('/api/datenkern/rueckgaengig',{toRevision:1,expectedRevision:check.basisFreigabe,pruefsumme:check.pruefsumme,note:null,bestaetigt:check.abweichungen.map(item=>item.code)});
  const {servicePrices}=await p.ok('/api/state');
  assert.equal(servicePrices.prices.basis,16900);assert.equal(servicePrices.revision,3);
  assert.equal((await p.create()).source.amountCents,20900);
});

test('Alter Katalog: Zeilen folgen dem geltenden Preis; Texte veröffentlichen oder wiederherstellen legt nie einen eigenen Preis an',async t=>{
  const p=await panel(t);
  const service=async id=>(await p.ok('/api/website-catalog')).services.find(item=>item.catalogId===id);
  assert.equal((await service('basis')).draft.priceCents,16900);
  await newPrices(p);
  let basis=await service('basis');
  assert.equal(basis.draft.priceCents,18900);assert.equal(basis.published.priceCents,18900);
  assert.equal((await p.ok('/api/website-catalog',{action:'publish',id:basis.id,version:basis.version,status:'active',content:{...basis.draft,summary:'Neuer Text'}})).catalog.services.find(item=>item.catalogId==='basis').published.priceCents,18900);
  assert.deepEqual((await readServicePrices(p.env)).own,{},'nur der Text wurde geändert');

  // Eine frühere Fassung enthält den alten Preis. Zurück kommt nur der Text; der Preis gehört in „Dienstleistungen“ oder die Fassung.
  const history=await p.ok('/api/website-catalog',{action:'history',kind:'service',id:basis.id});
  basis=await service('basis');
  await p.ok('/api/website-catalog',{action:'restore',id:basis.id,version:basis.version,revisionId:history.revisions.find(item=>item.kind==='baseline').id});
  basis=await service('basis');assert.equal(basis.draft.priceCents,18900);
  await p.ok('/api/website-catalog',{action:'publish',id:basis.id,version:basis.version,status:'active',content:{...basis.draft,priceCents:14900}});
  assert.deepEqual((await readServicePrices(p.env)).own,{});
  assert.equal((await service('basis')).published.priceCents,18900);
});

test('Bestand mit alten Preisen: Beim Start folgen die Katalogzeilen den geltenden Preisen, eigene Preise bleiben',async t=>{
  const p=await panel(t);
  await p.ok('/api/website-catalog');await p.ok('/api/service-prices',{version:0,prices:{ozon:8900}});
  p.env.DB.sql.prepare("UPDATE website_services SET draft=json_set(draft,'$.priceCents',14900),published=json_set(published,'$.priceCents',14900) WHERE catalog_id='basis'").run();
  const again=await panel(t,{},{...environment(),DB:p.env.DB});
  const services=(await again.ok('/api/website-catalog')).services,price=id=>services.find(item=>item.catalogId===id).published.priceCents;
  assert.equal(price('basis'),16900);assert.equal(price('ozon'),8900);
});

test('Öffentliche Buchung zeigt geltende Preise, auch wenn eine alte Katalogfassung eingefroren ist',async t=>{
  const p=await panel(t),catalog=async()=>Object.fromEntries((await p.ok('/api/book/catalog',undefined,{signedIn:false})).services.map(item=>[item.id,item.price]));
  await p.ok('/api/website-catalog',{action:'create',content:{name:'Sonderpflege',priceCents:15000,slug:'sonderpflege'}});
  const custom=(await p.ok('/api/website-catalog')).services.find(item=>item.slug==='sonderpflege');
  await p.ok('/api/website-catalog',{action:'publish',id:custom.id,version:custom.version,status:'active',content:custom.draft});
  const frozen=()=>JSON.parse(p.env.DB.sql.prepare('SELECT payload FROM website_publications').get().payload).services.find(item=>item.catalogId==='basis').priceCents;
  assert.equal(frozen(),16900);assert.equal((await catalog())['svc:basis'],16900);
  await newPrices(p);
  assert.equal(frozen(),16900,'die übertragene Katalogfassung bleibt unveränderlich');
  const shown=await catalog();
  assert.equal(shown['svc:basis'],18900);assert.equal(shown['svc:ozon'],5900);assert.equal(shown['svc:motor'],10000);
  assert.equal(shown[custom.id],15000,'eigene Leistung ohne Katalogpreis behält ihren Preis');
  await setting(p.env,'numberAudit',true);
  const day=new Date(Date.now()+4*86400000).toISOString().slice(0,10);
  const booking={requestId:crypto.randomUUID(),service:'svc:basis',day,name:'Test Person',email:'booking@example.invalid',object:'Testobjekt',address:'Teststraße 1, 72108 Rottenburg',privacy:true,addons:[],photos:[],pickup:true};
  const made=await p.call('/api/book',booking,{signedIn:false});assert.equal(made.status,201,JSON.stringify(made.body));
  const order=JSON.parse(p.env.DB.sql.prepare('SELECT data FROM orders').get().data);
  assert.equal(order.source.amountCents,18900);
  // Abholung gewünscht: Der Preis hängt vom Ort ab und bleibt offen, bis der Betrieb ihn einträgt.
  const line=order.assessment.lines.find(item=>item.kind==='pickup');
  assert.equal(line?.priceOpen,true);assert.equal(line.amountCents,0);assert.match(line.description,/Rottenburg/);
  const without=await p.call('/api/book',{...booking,requestId:crypto.randomUUID(),pickup:false},{signedIn:false});assert.equal(without.status,201);
  const second=p.env.DB.sql.prepare('SELECT data FROM orders').all().map(row=>JSON.parse(row.data)).find(item=>item.source.pickupRequested!==true);
  assert.equal(second.assessment.lines.some(item=>item.kind==='pickup'),false);
});

test('Beschädigte Fassung: Panel läuft mit eingebauten und eigenen Preisen weiter und sagt es',async t=>{
  const p=await panel(t);await newPrices(p);await p.ok('/api/service-prices',{version:0,prices:{ozon:8900}});
  const warnings=[];t.mock.method(console,'warn',text=>warnings.push(String(text)));
  p.env.DB.sql.exec("DROP TRIGGER dk_releases_no_update;UPDATE dk_releases SET payload_json=json_set(payload_json,'$.priceModel.packages.classic.basePriceEur',1)");
  const {servicePrices}=await p.ok('/api/state');
  assert.deepEqual(servicePrices.prices,{ozon:8900});assert.match(servicePrices.notes.join(' '),/veröffentlichten Preise.*nicht.*eingebauten/i);
  assert.equal((await p.create()).source.amountCents,20900);
  assert.ok(warnings.some(text=>text.includes('fassung-preise')));
});

test('Anfrage, KI-Vorschau und Werkstattbuch rechnen mit denselben veröffentlichten Werten',async t=>{
  const p=await panel(t);await newPrices(p);
  const prices=await readServicePrices(p.env),source={packageId:'basis',classId:'suv',extraIds:['ozon'],delivery:'Kunde bringt',amountCents:30900,pickupCents:0};
  assert.equal(assessmentSeed(source,prices.prices,prices.rules).reconciliationRequired,false,'Anfrage mit neuem Preis passt zum Katalog');
  assert.equal(assessmentSeed(source).reconciliationRequired,true,'mit den alten Werten wäre sie unstimmig');
  const pickedUp=city=>assessmentSeed({...source,packageId:'premium',delivery:'Abholung',citySlug:city},prices.prices,prices.rules).lines.find(line=>line.kind==='pickup');
  assert.equal(pickedUp('nagold').priceOpen,undefined);assert.equal(pickedUp('alpirsbach').priceOpen,true);

  const book=workshopBook(prices),basis=book.packages.find(item=>item.id==='basis');
  assert.equal(basis.amountCents,18900);assert.equal(basis.origin,'published');
  assert.equal(book.extras.find(item=>item.id==='motor').origin,'published','Motorraum steht im Preismodell');
  assert.equal(book.classes.find(item=>item.id==='suv').factorPercent,130);assert.equal(book.revision,1);
  assert.ok(book.pickup.freePlaces.includes('Nagold')&&!book.pickup.freePlaces.includes('Alpirsbach'));
  const proposal=workshopPriceProposal(source,prices);
  assert.equal(proposal.totalCents,30900);assert.match(proposal.lines[0].reason,/Veröffentlichter Preis.*130 %/);
  assert.equal(workshopPriceProposal({...source,packageId:'premium',delivery:'Abholung',citySlug:'nagold'},prices).lines.at(-1).amountCents,0);
  assert.equal(workshopPriceProposal({...source,packageId:'premium',delivery:'Abholung',citySlug:'alpirsbach'},prices).lines.at(-1).amountCents,null);

  const {runSteps}=await import('../server/mira/skills/index.mjs');
  const quote=await runSteps(p.env,false,'d'.repeat(64),[{name:'calculate_quote_draft',input:{packageId:'basis',classId:'suv'}}]);
  assert.equal(quote.results[0].value.totalCents,24900,'189 × 1,30 = 245,70 → 249');
});
