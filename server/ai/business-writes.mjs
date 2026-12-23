import {randomBytes} from 'node:crypto';
import {digest} from '../auth.mjs';
import {miraObjectLog} from './object-audit.mjs';
import {getCustomer,saveCustomer} from '../../src/customers.mjs';
import {createOrder,getOrder,saveOrder} from '../../src/worker.mjs';
import {need,transition,cents} from '../../src/domain.mjs';
import {recordOperationIssue,assertCurrentRecordOperation} from '../../src/record-compat.mjs';
import {hash} from '../qonto.mjs';
import {mutateWebsiteCatalog} from '../../src/website-catalog.mjs';

const map={
  'Kundenakte ändern':{tool:'customer.record.update',fields:{Name:'name',Firma:'company','E-Mail':'email',Telefon:'phone',Adresse:'address',Ort:'city',Rechnungsanschrift:'billingAddress',Notiz:'note'}},
  'Auftrag ändern':{tool:'order.record.update',fields:{Name:'name',Firma:'company','E-Mail':'email',Telefon:'phone',Adresse:'address',Ort:'city',Fahrzeug:'vehicle',
    Kennzeichen:'plate',Notiz:'note',Wunschtermin:'desiredDate',Zeitfenster:'timeWindow'}}
};
const lengths={name:180,company:180,email:180,phone:80,address:600,city:180,billingAddress:600,note:1600,vehicle:180,plate:80,desiredDate:80,timeWindow:100};
const allowed=(key,value)=>typeof value==='string'&&value.trim().length>0&&value.length<=lengths[key]&&
  (key!=='email'||/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value));

async function openOrder(env,id,synthetic){
  need(id,'Bitte zuerst den gewünschten Auftrag öffnen.');
  const order=await getOrder(env,id);
  need(order.synthetic===synthetic&&!recordOperationIssue(order,'write'),'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  return order;
}
async function linkedCustomer(env,order){
  const link=await env.DB.prepare('SELECT customer_id FROM customer_orders WHERE order_id=?').bind(order.id).first();
  need(link,'Der Auftrag ist noch keiner Kundenakte zugeordnet.',409);
  const c=await getCustomer(env,link.customer_id);
  need(c.synthetic===order.synthetic&&!recordOperationIssue(c,'write'),'Kundenakte ist nicht verfügbar.',404);
  const blocked=await env.DB.prepare(`SELECT 1 FROM customer_orders l JOIN orders o ON o.id=l.order_id
    WHERE l.customer_id=? AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') IN ('blocked','anonymized') LIMIT 1`).bind(c.id).first();
  need(!blocked,'Kundenakte ist gesperrt.',409);
  return c;
}
async function pageRow(env,slug){
  const row=await env.DB.prepare("SELECT id,slug,version,draft FROM website_pages WHERE slug=? AND status IN ('draft','active')").bind(slug).first();
  need(row,'Seitenentwurf nicht gefunden.',404);return row;
}

export async function previewMiraBusinessWrite(env,command,id,synthetic){
  const edit=/^(Kundenakte ändern|Auftrag ändern): ([^:\n]{2,30}): ([^\r\n]{1,1600})$/u.exec(command);
  const offer=/^Angebotsentwurf speichern: ([^\r\n]{3,500}) für (\d{1,7})(?:[,.](\d{1,2}))? (?:Euro|€)[.!]?$/iu.exec(command);
  const website=/^Website-Entwurf: ([a-z0-9-]{2,120}), (Titel|Beschreibung): ([^\r\n]{1,500})$/u.exec(command);
  const creation=/^(Kundenakte anlegen|Auftrag anlegen): ([^\r\n]{2,180})$/u.exec(command);
  const issue=/^Angebot erstellen[.!]?$/iu.test(command);
  if(creation)return {tool:creation[1]==='Kundenakte anlegen'?'customer.record.create':'order.record.create',input:{value:creation[2].trim()},
    summary:creation[1]+'. Es wird nichts versendet.',details:[creation[2]]};
  if(issue){
    need(!synthetic,'Testaufträge stellen keine Kundenangebote bereit.',409);
    const order=await openOrder(env,id,synthetic);
    ensureIssuableOffer(order);
    return {tool:'order.offer.create',input:{orderId:order.id,version:order.version},
      summary:'Geprüftes Angebot '+order.wg+' erstellen. Es wird nicht versendet.',
      details:[order.assessment.services??'',new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(order.assessment.totalCents/100)]};
  }
  if(!edit&&!offer&&!website)return null;
  if(website){
    need(!synthetic,'Testaufträge ändern keine Website-Entwürfe.',409);
    const page=await pageRow(env,website[1]);
    return {tool:'website.page.draft',input:{slug:page.slug,version:page.version,field:website[2]==='Titel'?'title':'lead',value:website[3].trim()},
      summary:'Website-Seitenentwurf bearbeiten. Es wird nichts veröffentlicht.',details:[page.slug,website[2],website[3]]};
  }
  const order=await openOrder(env,id,synthetic);
  if(offer){
    const amountCents=Number(offer[2])*100+Number((offer[3]??'').padEnd(2,'0'));
    validateOffer(order,offer[1],amountCents);
    return {tool:'order.offer.draft',input:{orderId:order.id,version:order.version,value:offer[1].trim(),amountCents},
      summary:'Angebotsentwurf für '+order.wg+' speichern. Kein Versand und keine Kundenannahme.',
      details:[offer[1],new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(amountCents/100)]};
  }
  const {tool,fields}=map[edit[1]],field=fields[edit[2]],value=edit[3].trim();
  need(allowed(field,value),'Feld oder Wert ist ungültig.');
  const customer=tool==='customer.record.update'?await linkedCustomer(env,order):null;
  if(!customer)need(!order.acceptance&&!order.invoice&&!order.offer,'Festgeschriebene Auftragsdaten bleiben unverändert. Bitte den regulären Änderungsablauf nutzen.',409);
  return {tool,input:{orderId:order.id,version:order.version,field,value,...(customer?{customerId:customer.id,customerVersion:customer.version}:{})},
    summary:edit[1]+' am Auftrag '+order.wg+'. Es wird nichts versendet.',details:[edit[2],value]};
}

function validateOffer(order,value,amount){
  need(order.status==='Preise prüfen'&&!order.acceptance&&!order.offer&&!order.invoice,
    'Angebotsentwurf nur vor Freigabe und Festschreibung möglich.',409);
  need(typeof value==='string'&&value.trim().length>=3&&value.length<=500&&cents(amount)>0,'Leistung und Bruttobetrag fehlen.');
}
function ensureIssuableOffer(order){
  need(order.status==='Preise prüfen'&&!order.acceptance&&!order.offer&&!order.invoice&&
    order.assessment&&cents(order.assessment.totalCents)>0&&order.assessment.services,'Ein geprüfter Angebotsentwurf ist erforderlich.',409);
  // Probelauf ohne Speichern: Was die Freigabe ablehnt (z. B. offener Abholpreis), steht schon in der Vorschau.
  transition(order,'confirm',{});
}
export async function executeMiraBusinessWrite(env,tool,input,synthetic){
  if(tool==='customer.record.create'){
    need(allowed('name',input.value),'Kundenname ist ungültig.');
    await saveCustomer(env,{customer:{name:input.value}},synthetic);
    return {ok:true,reply:'Kundenakte angelegt.'};
  }
  if(tool==='order.record.create'){
    need(allowed('name',input.value),'Auftragsname ist ungültig.');
    const order=await createOrder(env,{name:input.value},synthetic);
    return {ok:true,orderId:order.id,reply:'Auftrag '+order.wg+' angelegt.'};
  }
  if(tool==='website.page.draft'){
    need(!synthetic&&['title','lead'].includes(input.field),'Website-Feld ist nicht verfügbar.',409);
    const page=await pageRow(env,input.slug);
    need(page.version===input.version,'Der Seitenentwurf wurde seit der Vorschau geändert.',409);
    const before=JSON.parse(page.draft);
    const out=await mutateWebsiteCatalog(env,{action:'save-page',id:page.id,slug:page.slug,version:input.version,content:{...before,[input.field]:input.value}},
      ()=>{throw Error('Mira darf die Website nicht veröffentlichen.');},
      {auditDraft:(row,next)=>miraObjectLog(env,tool,row.id,0,input,{draft:row.draft},{version:next.version},next.at)});
    return {ok:true,actionId:input.requestId,reply:out.message};
  }
  const order=await openOrder(env,input.orderId,synthetic);
  need(order.version===input.version,'Der Auftrag wurde seit der Vorschau geändert.',409);
  if(tool==='order.offer.create'){
    need(!synthetic,'Testaufträge stellen keine Kundenangebote bereit.',409);
    ensureIssuableOffer(order);
    const next=transition(order,'confirm',{}),token=randomBytes(32).toString('hex');
    next.offerToken=token;next.operationId=input.requestId;
    const guard="EXISTS(SELECT 1 FROM orders WHERE id=? AND version=? AND json_extract(data,'$.operationId')=?)";
    const bound=[order.id,order.version+1,input.requestId];
    await saveOrder(env,next,order.version,'Mira: Angebot erstellt','owner',[
      env.DB.prepare('UPDATE offer_tokens SET revoked=1 WHERE order_id=? AND '+guard).bind(order.id,...bound),
      env.DB.prepare('INSERT INTO offer_tokens(hash,order_id,expires_at) SELECT ?,?,? WHERE '+guard).bind(digest(token),order.id,next.offer.expiresAt,...bound)
    ]);
    return {ok:true,orderId:order.id,reply:'Angebot erstellt. Es wurde nichts versendet.'};
  }
  if(tool==='customer.record.update'){
    const c=await linkedCustomer(env,order);
    need(c.id===input.customerId&&c.version===input.customerVersion&&Object.values(map['Kundenakte ändern'].fields).includes(input.field)&&allowed(input.field,input.value),
      'Kundenakte oder Feld wurde seit der Vorschau geändert.',409);
    assertCurrentRecordOperation(env,order,'write',order.version);
    await saveCustomer(env,{id:c.id,version:c.version,customer:{[input.field]:input.value}},synthetic,{orderGuard:{id:order.id,version:order.version}});
    return {ok:true,reply:'Kundenakte aktualisiert.'};
  }
  if(tool==='order.record.update'){
    need(!order.acceptance&&!order.invoice&&!order.offer,'Festgeschriebene Auftragsdaten bleiben unverändert.',409);
    need(Object.values(map['Auftrag ändern'].fields).includes(input.field)&&allowed(input.field,input.value),'Auftragsfeld oder Wert ungültig.');
    await saveOrder(env,{...order,source:{...order.source,[input.field]:input.value}},order.version,'Mira: Auftragsdaten aktualisiert','owner');
    return {ok:true,reply:'Auftragsdaten aktualisiert.'};
  }
  validateOffer(order,input.value,input.amountCents);
  const at=new Date().toISOString();
  const next=transition(order,'price',{services:input.value,totalCents:input.amountCents,pickupCents:0},at);
  const audit=env.DB.prepare(`INSERT INTO mira_action_log SELECT ?,?,?,?,?,?,?,?,NULL WHERE changes()=1`)
    .bind(input.requestId,tool,order.id,Number(synthetic),order.version+1,JSON.stringify(order.assessment??null),hash(next.assessment),at);
  await saveOrder(env,next,order.version,'Mira: Angebotsentwurf gespeichert','owner',[audit]);
  return {ok:true,actionId:input.requestId,reply:'Angebotsentwurf gespeichert. Kein Versand und keine Kundenannahme.'};
}

export async function undoMiraOfferDraft(env,entry,synthetic){
  const order=await openOrder(env,entry.order_id,synthetic);
  if(entry.undone_at)return {ok:true,alreadyUndone:true};
  need(!order.acceptance&&!order.offer&&!order.invoice&&order.version===entry.resulting_version&&order.assessment&&hash(order.assessment)===entry.after_hash,
    'Angebotsentwurf wurde geändert oder freigegeben.',409);
  const before=JSON.parse(entry.before_state),next={...order};
  if(before)next.assessment=before;else delete next.assessment;
  await saveOrder(env,next,order.version,'Mira: Angebotsentwurf rückgängig','owner',[
    env.DB.prepare('UPDATE mira_action_log SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()=1').bind(new Date().toISOString(),entry.id)
  ]);
  return {ok:true};
}
