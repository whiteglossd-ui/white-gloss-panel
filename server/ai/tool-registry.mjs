import {need,nextStep,berlinISO} from '../../src/domain.mjs';
import {billedTotalCents} from '../../src/order-billing.mjs';
import {getOrder} from '../../src/worker.mjs';
import {hash} from '../qonto.mjs';
import {saveInvoiceDraft} from '../qonto-billing.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {TOOL_RISK,authorizeMiraTool} from './guardrails.mjs';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const wg=/^WG-\d{6,12}$/;
/** @template Input @param {{risk:number,synthetic:boolean,validate:(input:any)=>Input,run:(env:any,input:Input,synthetic:boolean)=>Promise<object>}} tool */
const defineTool=tool=>({risk:tool.risk,synthetic:tool.synthetic,
  invoke:async(env,input,synthetic)=>tool.run(env,tool.validate(input),synthetic)});
const tools=new Map([
  ['order.status',defineTool({
    risk:TOOL_RISK.automatic,synthetic:true,
    validate(input){
      const {id='',number=''}=input??{};
      need(typeof id==='string'&&typeof number==='string'&&(!id||uuid.test(id))&&(!number||wg.test(number)), 'Ungültige Auftragskennung.');
      return {id,number};
    },
    async run(env,{id,number},synthetic){
      if(!id&&!number)return {reply:'Welchen Auftrag meinst du? Nenne mir die WG-Nummer oder öffne den Vorgang.'};
      const row=await env.DB.prepare(`SELECT id,wg,status,data FROM orders WHERE synthetic=?
        AND json_extract(data,'$.trash.deletedAt') IS NULL AND (wg=? OR (id=? AND ?='')) LIMIT 1`).bind(Number(synthetic),number,id,number).first();
      const order=row&&{...JSON.parse(row.data),status:row.status};
      if(!order||recordOperationIssue(order,'assistant'))return {reply:'Ich finde diesen Auftrag im aktuellen Bereich nicht. Bitte prüfe die WG-Nummer.'};
      return {reply:row.wg+' steht auf „'+order.status+'“. Nächster Schritt: '+nextStep(order)+'.',orderId:row.id};
    }
  })],
  ['invoice.draft.addLine',defineTool({
    risk:TOOL_RISK.confirmation,synthetic:true,
    validate(input){
      need(input&&Object.keys(input).every(key=>['orderId','version','title','amountCents','requestId','confirmed'].includes(key)),'Ungültige Entwurfsaktion.');
      const {orderId,version,title,amountCents,requestId}=input;
      need(uuid.test(orderId??'')&&uuid.test(requestId??'')&&Number.isSafeInteger(version)&&version>=1&&typeof title==='string'&&title.trim().length>0&&title.trim().length<=180
        &&Number.isSafeInteger(amountCents)&&amountCents>0&&amountCents<=100000000,'Die Zusatzposition ist unvollständig.');
      return {orderId,version,title:title.trim(),amountCents,requestId};
    },
    async run(env,input,synthetic){
      const order=await getOrder(env,input.orderId);
      need(order.synthetic===synthetic&&!recordOperationIssue(order,'invoice'),'Auftrag ist in diesem Bereich nicht verfügbar.',404);
      const prior=order.invoiceDraftOperations?.find(operation=>operation.id===input.requestId);
      const fingerprint=hash([input.version,input.title,input.amountCents]);
      if(prior){
        need(prior.fingerprint===fingerprint,'Dieses Aktionskennzeichen wurde bereits verwendet.',409);
        return {ok:true,alreadyApplied:true,actionId:prior.id,orderId:order.id,totalCents:billedTotalCents(order)};
      }
      need(order.version===input.version,'Der Auftrag wurde seit der Mira-Vorschau geändert.',409);
      need(order.offer&&(!order.invoice||order.invoice.provider==='qonto'&&order.invoice.status==='canceled'),
        'Für diesen Auftrag ist kein freier Rechnungsentwurf verfügbar. Eine ausgestellte Rechnung bleibt unverändert.',409);
      const draft=order.invoiceDraft,offer=order.offer,discountCents=draft?.discountCents??offer.discountCents??0,
        lines=draft?.lines?.length?draft.lines:offer.lines?.length?offer.lines:
          [{title:'Fahrzeugaufbereitung',description:offer.services??'',amountCents:offer.totalCents+discountCents}];
      const changed=await saveInvoiceDraft(env,order,{
        lines:[...lines,{title:input.title,description:'Nach Absprache ergänzt',amountCents:input.amountCents}],discountCents,
        reason:'Mira-Zusatzposition nach Bestätigung: '+input.title
      },{miraOperation:{id:input.requestId,fingerprint}});
      return {ok:true,actionId:input.requestId,orderId:changed.id,totalCents:billedTotalCents(changed)};
    }
  })]
]);

// A deliberately small JSON Schema subset shared by discovery and execution.
const schemas=Object.freeze({
  'mail.search':{properties:{query:{type:'string',minLength:2,maxLength:160},accountId:{type:'integer',minimum:1},smart:{type:'string',enum:['action','customers','finance','other']}},required:['query']},
  'whatsapp.search':{properties:{query:{type:'string',minLength:2,maxLength:160}},required:['query']},
  'calendar.day.inspect':{properties:{day:{type:'string',pattern:'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'}},required:['day']},
  'receipt.hunt':{properties:{},required:[]},
  'supplier.prepare':{properties:{},required:[]},
  'cloud.search':{properties:{query:{type:'string',minLength:2,maxLength:160}},required:['query']},
  'finance.month.status':{properties:{month:{type:'string',pattern:'^20[0-9]{2}-(0[1-9]|1[0-2])$'}},required:['month']}
});
function validateSchema(schema,value){
  need(value&&typeof value==='object'&&!Array.isArray(value),'JSON-Objekt erwartet.');
  need(Object.keys(value).every(key=>Object.hasOwn(schema.properties,key)),'Unbekanntes Werkzeugargument.');
  for(const key of schema.required)need(Object.hasOwn(value,key),'Pflichtargument fehlt.');
  for(const [key,input] of Object.entries(value)){
    const field=schema.properties[key];
    if(field.type==='string')need(typeof input==='string'&&input.trim().length>=(field.minLength??0)&&input.length<=(field.maxLength??180)
      &&(!field.enum||field.enum.includes(input))&&(!field.pattern||new RegExp(field.pattern).test(input)),'Ungültiges Werkzeugargument.');
    else need(Number.isSafeInteger(input)&&input>=(field.minimum??0),'Ungültiges Werkzeugargument.');
  }
  return value;
}
const addRead=(name,synthetic,run)=>tools.set(name,defineTool({risk:TOOL_RISK.automatic,synthetic,
  validate:value=>validateSchema(schemas[name],value),run}));
addRead('mail.search',true,async(env,input,synthetic)=>{
  const {listMessages,listQuery}=await import('../mailbox-center.mjs');
  const params=new URLSearchParams({q:input.query,folder:'INBOX',limit:'8'});
  if(input.smart)params.set('smart',input.smart);
  const {messages,total}=await listMessages(env,Number(synthetic),{...listQuery(params),accountId:input.accountId??null});
  return {reply:total+' passende E-Mails im Posteingang.',items:messages.map(row=>({title:row.subject,link:'#mail='+row.id}))};
});
addRead('whatsapp.search',true,async(env,input,synthetic)=>{
  const {searchWhatsAppLocal}=await import('../whatsapp.mjs');
  const {more,items}=await searchWhatsAppLocal(env,input.query,synthetic);
  return {reply:(more?'Mindestens ':'')+items.length+' passende WhatsApp-Nachrichten.',items};
});
addRead('calendar.day.inspect',true,async(env,input,synthetic)=>{
  const probe=new Date(input.day+'T00:00:00Z');
  need(Number.isFinite(+probe)&&probe.toISOString().slice(0,10)===input.day,'Kalendertag ungültig.');
  const from=berlinISO(input.day+'T00:00'),to=berlinISO(new Date(+probe+86400000).toISOString().slice(0,10)+'T00:00');
  const row=await env.DB.prepare(`SELECT COUNT(*) n FROM appointments a JOIN orders o ON o.id=a.order_id
    WHERE o.synthetic=? AND json_extract(o.data,'$.trash.deletedAt') IS NULL
      AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')
      AND a.start<? AND a.end>?`).bind(Number(synthetic),to,from).first();
  return {reply:input.day+' · '+row.n+' Termine im Panel. Externe Kalender wurden nicht geprüft.'};
});
addRead('receipt.hunt',false,async env=>{
  const {huntBankReceipts}=await import('../bank-accounting.mjs');
  const result=await huntBankReceipts(env);
  return {reply:result.skipped?'Qonto-Verbindung zuerst prüfen.':result.imported+' neue Belegkandidaten zur Prüfung. Es wurde keine Zahlung ausgelöst.'};
});
addRead('supplier.prepare',false,async env=>{
  const {prepareSupplierDrafts}=await import('../supplier-drafts.mjs');
  const result=await prepareSupplierDrafts(env);
  return {reply:result.prepared+' Lieferantenentwürfe vorbereitet. Es wurde nichts an Qonto übermittelt.'};
});
addRead('cloud.search',true,async(env,input,synthetic)=>{
  const {searchCloud}=await import('../cloud.mjs');
  const hits=await searchCloud(env,Number(synthetic),input.query);
  return {reply:hits.length+' passende Cloud-Dokumente.',items:hits.slice(0,8).map(hit=>({title:hit.name,detail:hit.location}))};
});
addRead('finance.month.status',false,async(env,input)=>{
  const {monthView,bookData}=await import('../bookkeeping-data.mjs');
  const view=monthView(await bookData(env),input.month);
  return {reply:input.month+' · '+(view.period?.kind==='close'&&!view.period.changed?'Abgeschlossen.':view.problems.length+' offene Prüfpunkte.')};
});
tools.set('invoice.supplement.issue',defineTool({
  risk:TOOL_RISK.confirmation,synthetic:false,
  validate(input){
    need(input&&typeof input==='object'&&Object.keys(input).every(key=>['orderId','version','title','amountCents','requestId'].includes(key)),'Ungültiger Nachtrag.');
    const {orderId,version,title,amountCents,requestId}=input;
    need(uuid.test(orderId??'')&&uuid.test(requestId??'')&&Number.isSafeInteger(version)&&version>=1&&typeof title==='string'&&title.trim()&&title.length<=160
      &&Number.isSafeInteger(amountCents)&&amountCents>0&&amountCents<=100000000,'Unvollständiger Nachtrag.');
    return {orderId,version,title:title.trim(),amountCents,requestId};
  },
  async run(env,input){
    const order=await getOrder(env,input.orderId),{issueSupplement}=await import('../order-invoices.mjs');
    const saved=await issueSupplement(env,order,{version:input.version,requestId:input.requestId,
      reason:'Nachtrag gemäß bestätigter Vereinbarung im Mira-Panel',lines:[{title:input.title,amountCents:input.amountCents}],vatBasisPoints:order.invoice?.vatBasisPoints});
    return {ok:true,orderId:order.id,number:saved.invoice.number};
  }
}));
for(const name of ['invoice.cancel','bank.transfer','account.changePermissions','settings.changeKeys','record.delete']){
  tools.set(name,defineTool({risk:TOOL_RISK.protected,synthetic:false,validate:value=>value,async run(){throw Error('Geschützt.');}}));
}
export function miraReadSchemas(){
  return Object.entries(schemas).filter(([name])=>name!=='receipt.hunt'&&name!=='supplier.prepare').map(([name,schema])=>({name,inputSchema:{type:'object',additionalProperties:false,...schema}}));
}

export async function runMiraTool(env,name,input,context){
  const tool=tools.get(name);
  need(tool,'Diese Aktion ist nicht im Mira-Toolregister verfügbar.',404);
  authorizeMiraTool(tool,context);
  return tool.invoke(env,input,context.synthetic===true);
}
