// Übergabe- und Rückgabeprotokoll (Gesamtauftrag vom 26.12.2026): Leistungen zuerst, sechs Lackwerte,
// Angaben des Kunden vorab, kontaktlose Übergabe mit Vorab-Unterschrift und freigegebene Bestätigungspunkte.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import worker,{getOrder} from '../src/worker.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';
import {protocolDocument} from '../server/protocol-document.mjs';
import {protokollLeistungen,leistungenAbhaken,partnerleistungGewuenscht,paintFinding,vorabUnterschrift,protokollPunkteStand,freigegebenePunkte,neueProtokollPunkte} from '../src/protokoll.mjs';
import {protocolFormHTML,mountProtocolForm,collectProtocol,protocolSummaryHTML} from '../dist/client/protocol-form.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',customer='kundin@example.invalid',now='2026-12-26T10:00:00.000Z';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64');
const signature='data:image/png;base64,'+Buffer.concat([png,Buffer.alloc(300)]).toString('base64');
const lines=[
  {id:'package',kind:'package',catalogId:'premium',title:'Reinigung & Politur',description:'',amountCents:37900},
  {id:'extra:tierhaar',kind:'extra',catalogId:'tierhaar',title:'Tierhaarentfernung',description:'',amountCents:6000},
  {id:'extra:dellen',kind:'extra',catalogId:'dellen',title:'Dellenentfernung',description:'Nicht in der Summe, Preis nach Prüfung',amountCents:0},
  {id:'pickup',kind:'pickup',title:'Hol- und Bringservice',description:'',amountCents:0}
];

test('services come from the offer without prices, open partner work cannot be ticked off',()=>{
  const leistungen=protokollLeistungen({offer:{lines},assessment:{lines:[]}});
  assert.deepEqual(leistungen.map(l=>l.art),['paket','zusatz','offen','abholung']);assert.ok(leistungen[0].umfang.length>0,'the package lists what it contains');
  assert.doesNotMatch(JSON.stringify(leistungen),/37900|6000|amountCents|€/,'the protocol never carries prices');
  assert.deepEqual(protokollLeistungen({assessment:{lines:lines.slice(0,1)}}).map(l=>l.name),['Reinigung & Politur'],'without an offer the calculation counts');
  assert.deepEqual(leistungenAbhaken(leistungen,['package','extra:dellen']).map(l=>l.erledigt),[true,false,undefined,false]);
  assert.equal(partnerleistungGewuenscht({offer:{lines}}),true);assert.equal(partnerleistungGewuenscht({offer:{lines:lines.slice(0,2)}}),false);assert.equal(partnerleistungGewuenscht({source:{offeneExtras:['Autofolierung']}}),true);
});

test('paint thickness: one average per part, a finding only below 80 or above 250 µm',()=>{
  assert.deepEqual([79,80,250,251,'','abc',null,undefined].map(paintFinding),['duenn','','','dick','','','','']);
});

test('confirmation points stay a draft until released, every change is a draft again, and no point may take rights away',()=>{
  const start=protokollPunkteStand(undefined);assert.equal(start.status,'entwurf');assert.equal(freigegebenePunkte(undefined,'intake'),null,'customers do not see the draft');
  const released=neueProtokollPunkte(undefined,{freigeben:true},now);assert.equal(released.status,'freigegeben');assert.equal(freigegebenePunkte(released,'return').version,1);assert.equal(released.freigegebenAm,now);
  assert.equal(neueProtokollPunkte(released,{freigeben:true},now),null,'nothing changed, nothing stored');
  const changed=neueProtokollPunkte(released,{intake:'• Ich habe das Auto gesehen.\n\n- Die Fotos gehören dazu.',freigeben:false},now);
  assert.deepEqual(changed.intake,['Ich habe das Auto gesehen.','Die Fotos gehören dazu.']);assert.equal(changed.status,'entwurf');assert.equal(changed.version,2);assert.equal(freigegebenePunkte(changed,'intake'),null);
  for(const line of ['Ich verzichte auf spätere Reklamationen.','Eine Haftung ist ausgeschlossen.','Ich habe keine Ansprüche mehr.','Ich akzeptiere alle Mängel.','Später kann ich nicht mehr reklamieren.'])
    assert.throws(()=>neueProtokollPunkte(released,{return:line,freigeben:true},now),/§ 309 BGB/,line);
  assert.equal(neueProtokollPunkte(released,{return:'Meine Rechte sind nicht ausgeschlossen.',freigeben:true},now).status,'freigegeben');
  assert.throws(()=>neueProtokollPunkte(released,{return:'  \n '},now),/1 bis 12 Zeilen/);
  for(const art of ['intake','return','kontaktlos'])assert.ok(start[art].some(punkt=>/gesetzliche[n]? Rechte/.test(punkt)),art+' keeps the legal rights');
});

const mount=options=>{const dom=new JSDOM('<body>'+protocolFormHTML({company:{owner:'Lars'},remoteLabel:'Kundenunterschrift anfordern',...options})+'</body>'),form=dom.window.document.querySelector('form');mountProtocolForm(form);return {dom,form,change:(el,type='change')=>el.dispatchEvent(new dom.window.Event(type,{bubbles:true}))};};
const base={id:'o1',wg:'WG-1',source:{name:'Erika',plate:'FDS-WG 1'},offer:{lines,services:'Paket'},acceptance:{at:now}};
test('form: services first, removed questions are gone, contactless details only when they apply',()=>{
  const {form,change}=mount({kind:'intake',order:base});
  assert.deepEqual([...form.querySelectorAll(':scope > details > summary')].map(el=>el.textContent.trim()),['1. Leistungen','2. Fahrzeug & Übergabe','Kontaktlose Übergabe','3. Zustand & Schäden','4. Lackschichtdicke','5. Fotos & Videos','6. Unterschrift & Abschluss']);
  assert.doesNotMatch(form.textContent,/Strom vor Ort|Wasser vor Ort|Verschmutzung/);assert.doesNotMatch(form.textContent,/€/);assert.equal(form.querySelectorAll('[style]').length,0);
  const remote=form.querySelector('[data-submit="remote"]'),sign=form.querySelector('[data-submit="sign"]'),section=form.querySelector('details[data-when="kontaktlos"]');
  assert.deepEqual([section.hidden,remote.hidden,sign.hidden],[true,true,false]);
  const radio=form.querySelector('[name="presence"][value="kontaktlos"]');radio.checked=true;change(radio);assert.deepEqual([section.hidden,remote.hidden,sign.hidden],[false,false,true]);
  const [camera,gallery]=form.querySelectorAll('[data-photo-input]');assert.equal(camera.getAttribute('capture'),'environment');assert.equal(gallery.multiple,true);assert.equal(gallery.hasAttribute('capture'),false);assert.ok(form.querySelector('[data-panel-photos-open]'));
});
test('form: known damages and vehicle data of the customer are taken over once and stay visible',()=>{
  const vorab={at:now,plate:'FDS-WG 1',mileage:48000,keys:2,fuel:50,damages:[{area:'Motorhaube',kind:'Kratzer',size:'',note:'3 cm'}],note:'Fensterheber hinten defekt'};
  const {form}=mount({kind:'intake',order:{...base,vorab}});
  assert.equal(form.elements.mileage.value,'48000');assert.equal(form.elements.keys.value,'2');assert.equal(form.elements.condition.value,'Fensterheber hinten defekt');assert.equal(form.querySelectorAll('[data-damage-row]').length,1);assert.match(form.querySelector('.vorab-kunde').textContent,/Schon ins Protokoll übernommen/);
  const saved=mount({kind:'intake',order:{...base,vorab},protocol:{mileage:48100}}).form;assert.equal(saved.elements.mileage.value,'48100','a saved protocol is never overwritten');assert.match(saved.querySelector('.vorab-kunde').textContent,/schon gespeichert/);
  assert.equal(mount({kind:'return',order:{...base,vorab}}).form.querySelector('.vorab-kunde'),null);
});
test('form: paint details open only for a finding and return services are ticked off',async()=>{
  const {form,change}=mount({kind:'return',order:base}),row=form.querySelector('[data-panel="Motorhaube"]'),value=row.querySelector('[data-paint-value]'),detail=row.querySelector('[data-paint-detail]');
  value.value='120';change(value,'input');assert.equal(detail.hidden,true);
  value.value='70';change(value,'input');assert.equal(detail.hidden,false);assert.match(detail.textContent,/dünn/);assert.match(detail.textContent,/begrenzt polieren/);
  value.value='300';change(value,'input');assert.match(detail.textContent,/Nachlackierung/);row.querySelector('[data-paint-option]').selectedIndex=2;const option=row.querySelector('[data-paint-option]').value;
  assert.equal(form.querySelector('[name="leistung"][value="extra:dellen"]'),null,'open partner work has no tick');
  form.querySelector('[name="leistung"][value="package"]').checked=true;form.elements.workComplete.checked=true;
  const data=await collectProtocol(form,async()=>{throw Error('no upload expected');});
  assert.deepEqual(data.leistungenErledigt,['package']);assert.equal(data.workComplete,true);assert.equal(data.paint.readings.length,1);assert.deepEqual([data.paint.readings[0].panel,data.paint.readings[0].values,data.paint.readings[0].option],['Motorhaube',[300],option]);
  assert.ok(!('soilingInside' in data)&&!('soilingOutside' in data));
});
test('form: the draft of the confirmation points is marked, released points are shown',()=>{
  const punkte=protokollPunkteStand(undefined),draft=mount({kind:'intake',order:base,punkte}).form;assert.match(draft.querySelector('.punkte-entwurf').textContent,/Entwurf.*Der Kunde sieht diese Punkte noch nicht/s);
  const released=mount({kind:'intake',order:base,punkte:neueProtokollPunkte(undefined,{freigeben:true},now)}).form;assert.equal(released.querySelector('.punkte-entwurf'),null);assert.equal(released.querySelectorAll('.bestaetigung-punkte li').length,punkte.intake.length);
});

async function fixture(t){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,4).toString('base64'),CUSTOMER_ACCESS_APPROVED:'true',DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,bytes,o){files.set(id,{body:new Uint8Array(bytes),httpMetadata:o?.httpMetadata??{}});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(async()=>{await chatNotificationsSettled();env.DB.close();});
  const app=await createApplication(env),session=async email=>{const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();return '__Host-wg-session='+raw;};
  const cookies={customer:await session(customer),stranger:await session('fremd@example.invalid')};
  const portal=async(path,who='customer',data)=>{const response=await app.fetch(new Request(origin+'/api/portal/'+path,{method:data===undefined?'GET':'POST',headers:{origin,cookie:cookies[who],'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)}));return {status:response.status,data:await response.json()};};
  const panel=async(path,data)=>{const response=await worker.fetch(new Request(origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{origin,'oai-authenticated-user-email':owner,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)}),env);return {status:response.status,data:await response.json()};};
  const upload=async(id,kind,params='')=>{const response=await worker.fetch(new Request(origin+'/api/upload/'+id+'?kind='+kind+params,{method:'POST',headers:{origin,'oai-authenticated-user-email':owner,'Content-Type':'image/png'},body:png}),env);assert.equal(response.status,200);return (await response.json()).id;};
  const id=randomUUID(),order={id,wg:'WG-PROTOKOLL',status:'Termin verbindlich',synthetic:false,source:{name:'Erika Muster',email:customer,vehicle:'VW Golf',plate:''},assessment:{lines,condition:'',totalCents:43900,pickupCents:0,pricesReviewed:true,services:''},offer:{lines,totalCents:43900,pickupCents:0,services:'Reinigung & Politur'},acceptance:{at:now,signature:'angebot'},appointment:{start:'2030-10-14T07:00:00.000Z',end:'2030-10-14T10:00:00.000Z',duration:180,delivery:'Abholung',location:'Musterweg 1',confirmation:{at:now}},notes:[],payments:[],createdAt:now};
  await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,order.wg,order.status,JSON.stringify(order),now,'test','fixture').run();
  return {env,id,portal,panel,upload};
}
test('customer fills vehicle data and known damages in advance, only for the own order and until the intake is signed',async t=>{
  const f=await fixture(t),route='o/'+f.id+'/fahrzeugangaben';
  const view=(await f.portal('me')).data.orders[0];assert.equal(view.vorab.offen,true);assert.match(view.vorab.tank,/genug Kraftstoff oder Ladung.*Partnerbetrieb/,'pickup with partner work names the longer way');assert.deepEqual(view.todo.filter(task=>task.optional).map(task=>task.kind),['vehicle-data']);
  const input={plate:'FDS-WG 7',mileage:'48000',keys:'2',fuel:'50',note:'Fensterheber hinten defekt',damages:[{area:'Motorhaube',kind:'Kratzer',note:'3 cm'}]};
  assert.equal((await f.portal(route,'stranger',input)).status,403);assert.equal((await f.portal(route,'customer',{})).status,400,'an empty form is not stored');assert.equal((await f.portal(route,'customer',{...input,mileage:'viel'})).status,400);
  assert.equal((await f.portal(route,'customer',input)).status,200);
  let saved=await getOrder(f.env,f.id);const {at,damages:[damage],...facts}=saved.vorab;assert.ok(Date.parse(at));assert.deepEqual(facts,{plate:'FDS-WG 7',mileage:48000,keys:2,fuel:50,note:'Fensterheber hinten defekt'});assert.deepEqual([damage.area,damage.kind,damage.note,damage.photo],['Motorhaube','Kratzer','3 cm','']);
  assert.equal(saved.source.plate,'FDS-WG 7','a missing plate is filled');assert.equal(saved.sourceHistory.at(-1).by,'Kunde');
  const again=(await f.portal('me')).data.orders[0];assert.equal(again.vorab.mileage,48000);assert.equal(again.todo.some(task=>task.kind==='vehicle-data'),false);
  assert.equal((await f.portal(route,'customer',{...input,plate:'FDS-WG 8',mileage:'48050'})).status,200);saved=await getOrder(f.env,f.id);assert.equal(saved.vorab.mileage,48050);assert.equal(saved.vorabHistory.length,1);assert.equal(saved.source.plate,'FDS-WG 7','an existing plate is changed only by the operator');
  await f.env.DB.prepare("UPDATE orders SET version=version+1,data=json_set(data,'$.intake.operatorSignature','x') WHERE id=?").bind(f.id).run();
  assert.equal((await f.portal(route,'customer',input)).status,409);
});
test('contactless with a prior signature: the operator signs alone, the points of the customer are kept, the PDF is complete',async t=>{
  const f=await fixture(t),route='o/'+f.id+'/uebergabe',state=async()=>(await f.panel('state')).data;
  let view=(await f.portal('me')).data.orders[0];assert.equal(view.handover.intake.punkte,null,'a draft is never shown to customers');
  const plan={kind:'intake',mode:'contactless',keyMethod:'deposit',keyLocation:'Briefkasten neben der Garage',recipientName:'',recipientContact:'',handoverNote:'Auto steht im Hof',operatorOnlyProtocol:true,customerName:'Erika Muster',confirmed:true,signature};
  // Lars gibt die Punkte frei. Danach muss der Kunde genau diese Fassung bestätigen.
  const points=(await state()).settings.protocolPoints;assert.equal(points.status,'entwurf');
  assert.equal((await f.panel('settings',{protocolIntakePoints:points.intake.join('\n'),protocolReturnPoints:points.return.join('\n'),protocolContactlessPoints:points.kontaktlos.join('\n'),protocolPointsApproved:true})).status,200);
  view=(await f.portal('me')).data.orders[0];assert.equal(view.handover.intake.punkte.version,1);assert.ok(view.handover.intake.punkte.punkte.length>0);
  assert.equal((await f.portal(route,'customer',{...plan,snapshotHash:view.handover.intake.snapshotHash})).status,409,'the shown version of the points is required');
  assert.equal((await f.portal(route,'customer',{...plan,punkteVersion:1,snapshotHash:view.handover.intake.snapshotHash})).status,200);
  let order=await getOrder(f.env,f.id);assert.ok(vorabUnterschrift(order,'intake'));assert.equal(order.handover.intake.bestaetigung.version,1);
  const protocol={kind:'intake',customerAbsent:true,mileage:48000,damages:[],paint:{readings:[{panel:'Dach',values:[70],option:'Nur leicht und begrenzt polieren'}]},photos:[],operatorName:'Lars',keyLocation:'gefälschter Ort'};
  const prepared=await f.panel('protocol/prepare',{id:f.id,version:order.version,kind:'intake',protocol});assert.equal(prepared.status,200,JSON.stringify(prepared.data));
  assert.equal(prepared.data.protocol.keyLocation,'Briefkasten neben der Garage','the signed details of the customer win');assert.equal(prepared.data.protocol.vorab.at,order.handover.intake.at);assert.deepEqual(prepared.data.protocol.bestaetigung.punkte,view.handover.intake.punkte.punkte);
  const operator=await f.upload(f.id,'signature','&draft='+prepared.data.id+'&hash='+prepared.data.hash);
  const done=await f.panel('action',{id:f.id,version:order.version,action:'protocolRequest',input:{kind:'intake',customerAbsent:true,draftId:prepared.data.id,snapshotHash:prepared.data.hash,operatorSignature:operator,signaturesConfirmed:true}});
  assert.equal(done.status,200,JSON.stringify(done.data));order=await getOrder(f.env,f.id);
  assert.equal(order.status,'In Arbeit','no second customer signature is needed');assert.equal(order.pending?.intake,undefined);assert.equal(order.intake.customerSignature,order.handover.intake.signature);assert.equal(order.intake.operatorSignature,operator);assert.deepEqual(order.intake.leistungen.map(l=>l.art),['paket','zusatz','offen','abholung']);
  assert.match(protocolSummaryHTML(order.intake,'intake'),/vorab digital/);
  const pdf=await protocolDocument(f.env,order,'intake');assert.equal(Buffer.from(pdf.bytes.subarray(0,5)).toString(),'%PDF-');
  assert.equal((await f.portal(route,'customer',{...plan,punkteVersion:1,snapshotHash:view.handover.intake.snapshotHash})).status,409,'the plan is closed with the protocol');
});
