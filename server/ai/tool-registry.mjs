import {toolGroup,assertEnabled} from '../mira/skills/policy.mjs';
import {need,nextStep,berlinISO} from '../../src/domain.mjs';
import {billedTotalCents} from '../../src/order-billing.mjs';
import {getOrder,createOrder} from '../../src/worker.mjs';
import {hash} from '../qonto.mjs';
import {saveInvoiceDraft} from '../qonto-billing.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {TOOL_RISK,authorizeMiraTool,shortSummary} from './guardrails.mjs';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const wg=/^WG-\d{6,12}$/;
/** @template Input @returns {{risk:number,synthetic:boolean,validate:(input:any)=>any,invoke:(env:any,input:any,synthetic:boolean)=>Promise<object>}} @param {{risk:number,synthetic:boolean,validate:(input:any)=>Input,run:(env:any,input:Input,synthetic:boolean)=>Promise<object>}} tool */
const defineTool=tool=>({risk:tool.risk,synthetic:tool.synthetic,
  validate:tool.validate,invoke:async(env,input,synthetic)=>tool.run(env,tool.validate(input),synthetic)});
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
export function validateSchema(schema,value){
  need(value&&typeof value==='object'&&!Array.isArray(value),'JSON-Objekt erwartet.');
  need(Object.keys(value).every(key=>Object.hasOwn(schema.properties,key)),'Unbekanntes Werkzeugargument.');
  for(const key of schema.required)need(Object.hasOwn(value,key),'Pflichtargument fehlt.');
  for(const [key,input] of Object.entries(value)){
    const field=schema.properties[key];
    if(field.type==='string')need(typeof input==='string'&&input.trim().length>=(field.minLength??0)&&input.length<=(field.maxLength??180)
      &&(!field.enum||field.enum.includes(input))&&(!field.pattern||new RegExp(field.pattern).test(input)),'Ungültiges Werkzeugargument.');
    else if(field.type==='boolean')need(typeof input==='boolean','Ungültiges Werkzeugargument.');
    else need(Number.isSafeInteger(input)&&input>=(field.minimum??0)&&input<=(field.maximum??Number.MAX_SAFE_INTEGER)&&(!field.enum||field.enum.includes(input)),'Ungültiges Werkzeugargument.');
  }
  return value;
}
const addRead=(name,synthetic,run)=>tools.set(name,defineTool({risk:['receipt.hunt','supplier.prepare'].includes(name)?TOOL_RISK.confirmation:TOOL_RISK.automatic,synthetic,
  validate:value=>validateSchema(schemas[name],value),run}));
addRead('mail.search',true,async(env,input,synthetic)=>{
  const {listMessages,listQuery}=await import('../mailbox-center.mjs');
  const params=new URLSearchParams({q:input.query,folder:'INBOX',limit:'8'});
  if(input.smart)params.set('smart',input.smart);
  const {messages,total}=await listMessages(env,Number(synthetic),{...listQuery(params),accountId:input.accountId??null,hidePrivate:true});
  return {reply:total+' passende E-Mails im Posteingang.',items:messages.map(row=>({title:row.subject,link:'#mail='+row.id,writeTarget:row.id}))};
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
  return {reply:hits.length+' passende Cloud-Dokumente.',items:hits.slice(0,8).map(hit=>({title:hit.name,detail:hit.location,...(hit.type==='file'?{writeTarget:hit.id}:{} )}))};
});
addRead('finance.month.status',false,async(env,input)=>{
  const {monthView,bookData}=await import('../bookkeeping-data.mjs');
  const view=monthView(await bookData(env),input.month);
  return {reply:input.month+' · '+(view.period?.kind==='close'&&!view.period.changed?'Abgeschlossen.':view.problems.length+' offene Prüfpunkte.')};
});
const calendarWrite={properties:{orderId:{type:'string',pattern:uuid.source},version:{type:'integer',minimum:1},mode:{type:'string',enum:['book','move']},
  start:{type:'string',pattern:'^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$'},duration:{type:'integer',minimum:15},
  releaseReason:{type:'string',maxLength:180},requestId:{type:'string',pattern:uuid.source}},
  required:['orderId','version','mode','start','duration','releaseReason','requestId']};
tools.set('calendar.appointment.save',defineTool({risk:TOOL_RISK.confirmation,synthetic:true,
  validate:input=>validateSchema(calendarWrite,input),
  async run(env,input,synthetic){return (await import('./calendar.mjs')).applyMiraCalendar(env,input,synthetic);}
}));
const regularIssue={properties:{orderId:{type:'string',pattern:uuid.source},version:{type:'integer',minimum:1},vatBasisPoints:{type:'integer',enum:[0,700,1900]},
  clientId:{type:'string',pattern:uuid.source},sendMail:{type:'boolean'},clientReviewHash:{type:'string',pattern:'^[a-f0-9]{64}$'},
  draftReviewHash:{type:'string',pattern:'^(?:[a-f0-9]{64})?$'},issueDate:{type:'string',pattern:'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'},
  expectedIban:{type:'string',pattern:'^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'},requestId:{type:'string',pattern:uuid.source}},required:['orderId','version','vatBasisPoints','clientId','sendMail','clientReviewHash','draftReviewHash','issueDate','expectedIban','requestId']};
tools.set('invoice.regular.issue',defineTool({risk:TOOL_RISK.confirmation,synthetic:false,
  validate:input=>validateSchema(regularIssue,input),
  async run(env,input){return (await import('./invoice-issue.mjs')).issueMiraInvoice(env,input);}
}));
const reviewHash={type:'string',pattern:'^[a-f0-9]{64}$'};
const qontoDraftSchemas={
  'supplier.document.submit':{properties:{requestId:{type:'string',pattern:uuid.source},documentId:{type:'string',pattern:uuid.source},
    invoiceNumber:{type:'string',minLength:2,maxLength:80},reviewHash},required:['requestId','documentId','invoiceNumber','reviewHash']},
  'invoice.reminder.send':{properties:{requestId:{type:'string',pattern:uuid.source},orderId:{type:'string',pattern:uuid.source},
    version:{type:'integer',minimum:1},reviewHash},required:['requestId','orderId','version','reviewHash']}
};
for(const [tool,schema] of Object.entries(qontoDraftSchemas))tools.set(tool,defineTool({risk:TOOL_RISK.confirmation,synthetic:false,
  validate:input=>validateSchema(schema,input),async run(env,input){
    const service=await import('./qonto-drafts.mjs');
    return tool==='supplier.document.submit'?service.executeMiraSupplier(env,input):service.executeMiraReminder(env,input);
  }
}));
const advisorAnswer={properties:{requestId:{type:'string',pattern:uuid.source},questionId:{type:'string',pattern:uuid.source},body:{type:'string',minLength:1,maxLength:1800}},
  required:['requestId','questionId','body']};
tools.set('advisor.question.answer',defineTool({risk:TOOL_RISK.confirmation,synthetic:false,
  validate:value=>validateSchema(advisorAnswer,value),
  async run(env,input){return (await import('../advisor-finance.mjs')).saveMiraAdvisorAnswer(env,input);}
}));
const followup={properties:{requestId:{type:'string',pattern:uuid.source},orderId:{type:'string',pattern:uuid.source},invoiceId:{type:'string',pattern:uuid.source},
  version:{type:'integer',minimum:1},kind:{type:'string',enum:['supplement','correction']},reason:{type:'string',minLength:3,maxLength:400},
  title:{type:'string',minLength:2,maxLength:160},amountCents:{type:'integer',minimum:1}},
  required:['requestId','orderId','invoiceId','version','kind','reason']};
tools.set('invoice.followup.prepare',defineTool({risk:TOOL_RISK.confirmation,synthetic:true,
  validate:value=>validateSchema(followup,value),
  async run(env,input,synthetic){return (await import('./invoice-followups.mjs')).saveMiraFollowup(env,input,synthetic);}
}));
const customerNotice={properties:{requestId:{type:'string',pattern:uuid.source},orderId:{type:'string',pattern:uuid.source},
  version:{type:'integer',minimum:1},kind:{type:'string',enum:['offer','appointment']}},required:['requestId','orderId','version','kind']};
tools.set('customer.notice.send',defineTool({risk:TOOL_RISK.confirmation,synthetic:false,
  validate:value=>validateSchema(customerNotice,value),
  async run(env,input){return (await import('./customer-notices.mjs')).executeMiraCustomerNotice(env,input);}
}));
const businessOrder={requestId:{type:'string',pattern:uuid.source},orderId:{type:'string',pattern:uuid.source},version:{type:'integer',minimum:1}};
const fieldValue={field:{type:'string',minLength:1,maxLength:30},value:{type:'string',minLength:1,maxLength:1600}};
const recordCreate={properties:{requestId:{type:'string',pattern:uuid.source},value:{type:'string',minLength:2,maxLength:180}},required:['requestId','value']};
const businessSchemas={
  'customer.record.create':recordCreate,
  'order.record.create':recordCreate,
  'order.offer.create':{properties:businessOrder,required:Object.keys(businessOrder)},
  'customer.record.update':{properties:{...businessOrder,...fieldValue,customerId:{type:'string',pattern:uuid.source},customerVersion:{type:'integer',minimum:1}},
    required:[...Object.keys(businessOrder),'field','value','customerId','customerVersion']},
  'order.record.update':{properties:{...businessOrder,...fieldValue},required:[...Object.keys(businessOrder),'field','value']},
  'order.offer.draft':{properties:{...businessOrder,value:{type:'string',minLength:3,maxLength:500},amountCents:{type:'integer',minimum:1}},
    required:[...Object.keys(businessOrder),'value','amountCents']},
  'website.page.draft':{properties:{requestId:{type:'string',pattern:uuid.source},slug:{type:'string',pattern:'^[a-z0-9-]{2,120}$'},
    version:{type:'integer',minimum:1},...fieldValue},required:['requestId','slug','version','field','value']}
};
for(const [tool,schema] of Object.entries(businessSchemas))tools.set(tool,defineTool({risk:TOOL_RISK.confirmation,synthetic:!['website.page.draft','order.offer.create'].includes(tool),
  validate:input=>validateSchema(schema,input),async run(env,input,synthetic){return (await import('./business-writes.mjs')).executeMiraBusinessWrite(env,tool,input,synthetic);}
}));
const draftId={type:'string',pattern:uuid.source},digestValue={type:'string',pattern:'^[a-f0-9]{64}$'};
const draftSchemas={
  'task.draft.save':{properties:{requestId:draftId,id:draftId,expectedHash:digestValue,title:{type:'string',minLength:1,maxLength:200},
    due:{type:'string',pattern:'^(?:[0-9]{4}-[0-9]{2}-[0-9]{2})?$'}},required:['requestId','title']},
  'whatsapp.reply.draft':{properties:{requestId:draftId,messageId:draftId,body:{type:'string',minLength:1,maxLength:1600},
    conversationKey:{type:'string',pattern:'^[0-9+]{6,30}$'}},required:['requestId','messageId','body','conversationKey']},
  'mail.reply.draft':{properties:{requestId:draftId,messageId:draftId,body:{type:'string',minLength:1,maxLength:1600},targetHash:digestValue},
    required:['requestId','messageId','body','targetHash']},
  'mail.category.correct':{properties:{requestId:draftId,messageId:draftId,category:{type:'string',minLength:1,maxLength:20},expectedHash:digestValue},
    required:['requestId','messageId','category','expectedHash']}
};
for(const [tool,schema] of Object.entries(draftSchemas))tools.set(tool,defineTool({risk:TOOL_RISK.confirmation,synthetic:true,
  validate:input=>validateSchema(schema,input),async run(env,input,synthetic){return (await import('./draft-actions.mjs')).runDraftAction(env,tool,input,synthetic);}
}));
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
tools.set('portal.access.mail',defineTool({risk:TOOL_RISK.confirmation,synthetic:false,
  validate:input=>validateSchema({properties:{orderId:{type:'string',pattern:uuid.source},requestId:{type:'string',pattern:uuid.source},
    version:{type:'integer',minimum:1},confirmation:{type:'boolean'}},required:['orderId','requestId','version','confirmation']},input),
  async run(env,input){
    const {bookingMessage}=await import('../mira/skills/booking.mjs');
    const proposal=await bookingMessage(env,input.orderId,false,input.confirmation);
    need(proposal.input.version===input.version,'Auftrag oder Termin wurde geändert. Bitte erneut prüfen.',409);
    const result=await (await import('../mailbox.mjs')).sendMail(env,{...proposal.mail,confirmed:true,requestId:input.requestId},null,{expectedOrderVersion:input.version});
    need(result.ok,'Versand wurde nicht bestätigt.',409);
    return {ok:true,reply:'Die E-Mail wurde zum Versand angenommen.'};
  }
}));
const messageSchemas={
  'portal.send':{properties:{requestId:{type:'string',pattern:uuid.source},orderId:{type:'string',pattern:uuid.source},text:{type:'string',minLength:1,maxLength:4000}},required:['requestId','orderId','text']},
  'mail.send':{properties:{requestId:{type:'string',pattern:uuid.source},to:{type:'string',maxLength:320,pattern:'^[^\\s<>,;@]+@[^\\s<>,;@]+\\.[^\\s<>,;@]+$'},
    subject:{type:'string',minLength:1,maxLength:200},text:{type:'string',minLength:1,maxLength:4000},orderId:{type:'string',pattern:uuid.source},accountId:{type:'integer',minimum:1}},
    required:['requestId','to','subject','text']},
  'whatsapp.send':{properties:{requestId:{type:'string',pattern:uuid.source},conversationKey:{type:'string',pattern:'^[0-9+]{6,30}$'},
    sourceMessageId:{type:'string',pattern:uuid.source},body:{type:'string',minLength:1,maxLength:4000}},
    required:['requestId','conversationKey','sourceMessageId','body']}
};
for(const [name,schema] of Object.entries(messageSchemas)){
  tools.set(name,defineTool({risk:TOOL_RISK.confirmation,synthetic:false,validate(input){return validateSchema(schema,input);},
    async run(env,input,synthetic){
      if(name==='portal.send')return (await import('../chat.mjs')).sendMiraPortal(env,input);
      if(name==='mail.send'){
        const {mailAccountIsPrivate}=await import('../mailbox-policy.mjs');
        need(!await mailAccountIsPrivate(env,input.accountId??1),'Private Postfächer werden nicht über die KI versendet.',403);
      }
      const result=name==='mail.send'?await (await import('../mailbox.mjs')).sendMail(env,{...input,confirmed:true}):
        await (await import('../whatsapp.mjs')).sendMiraWhatsApp(env,{...input,confirmed:true},synthetic);
      need(result.ok===true,'Die Nachrichtenübergabe wurde nicht bestätigt. Bitte den Versandstatus prüfen.',409);
      return result;
    }}));
}
export function previewMiraMessage(tool,input){
  need(Object.hasOwn(messageSchemas,tool),'Versandwerkzeug nicht verfügbar.',404);
  need(!Object.hasOwn(input??{},'requestId'),'Versand-ID wird vom Panel vergeben.');
  const fields={...validateSchema(messageSchemas[tool],{...input,requestId:'00000000-0000-4000-8000-000000000000'})};
  delete fields.requestId;
  return {tool,input:fields,summary:tool==='portal.send'?'Nachricht im Kundenportal · '+fields.text:tool==='mail.send'?'E-Mail an '+fields.to+' · '+fields.subject+' · '+fields.text:
    'WhatsApp an '+fields.conversationKey+' · '+fields.body};
}
for(const name of ['invoice.cancel','bank.transfer','account.changePermissions','settings.changeKeys','record.delete']){
  tools.set(name,defineTool({risk:TOOL_RISK.protected,synthetic:false,validate:value=>value,async run(){throw Error('Geschützt.');}}));
}
const objectSchemas=Object.freeze({
  'vehicle.registration.import':{properties:{requestId:{type:'string',pattern:uuid.source},orderId:{type:'string',pattern:uuid.source},
    orderVersion:{type:'integer',minimum:1},customerId:{type:'string',pattern:uuid.source},customerVersion:{type:'integer',minimum:1},
    vehicleId:{type:'string',pattern:uuid.source},vehicleVersion:{type:'integer',minimum:1},confirmed:{type:'boolean'},
    holderName:{type:'string',minLength:1,maxLength:180},vin:{type:'string',minLength:17,maxLength:17},plate:{type:'string',minLength:4,maxLength:40},
    make:{type:'string',minLength:1,maxLength:80},model:{type:'string',minLength:1,maxLength:80},
    firstRegistered:{type:'string',minLength:10,maxLength:10}},
    required:['requestId','orderId','orderVersion','customerId','customerVersion','confirmed','holderName','vin','plate','make','model','firstRegistered']},
  'workshop.protocol.update':{properties:{requestId:{type:'string',pattern:uuid.source},orderId:{type:'string',pattern:uuid.source},version:{type:'integer',minimum:1},
    kind:{type:'string',enum:['intake','return']},note:{type:'string',minLength:1,maxLength:900},check:{type:'string',minLength:1,maxLength:40},checked:{type:'boolean'}},
    required:['requestId','orderId','version','kind']},
  'task.setDone':{properties:{requestId:{type:'string',pattern:uuid.source},taskId:{type:'string',pattern:uuid.source},
    done:{type:'boolean'}},required:['requestId','taskId','done']},
  'order.setStatus':{properties:{requestId:{type:'string',pattern:uuid.source},orderId:{type:'string',pattern:uuid.source},version:{type:'integer',minimum:1},
    status:{type:'string',enum:['In Arbeit','Erledigt']},reason:{type:'string',minLength:3,maxLength:200}},required:['requestId','orderId','version','status','reason']},
  'authority.file.register':{properties:{requestId:{type:'string',pattern:uuid.source},fileId:{type:'string',pattern:uuid.source}},required:['requestId','fileId']},
  'mail.message.organize':{properties:{requestId:{type:'string',pattern:uuid.source},messageId:{type:'string',pattern:uuid.source},
    folder:{type:'string',enum:['Archive','INBOX']}},required:['requestId','messageId','folder']},
  'cloud.file.organize':{properties:{requestId:{type:'string',pattern:uuid.source},fileId:{type:'string',pattern:uuid.source},
    tag:{type:'string',minLength:1,maxLength:80},name:{type:'string',minLength:1,maxLength:180},folderId:{type:'string',pattern:'^[a-zA-Z0-9-]{1,60}$'}},required:['requestId','fileId']}
});
for(const [name,schema] of Object.entries(objectSchemas)){
  tools.set(name,defineTool({risk:TOOL_RISK.automatic,synthetic:true,validate(input){
    const value=validateSchema(schema,input);
    if(name==='cloud.file.organize')need(value.name!==undefined||value.folderId!==undefined||value.tag!==undefined,'Bitte Dateiname oder Zielordner angeben.');
    return value;
  },async run(env,input,synthetic){
    if(name==='vehicle.registration.import'){need(input.confirmed===true,'Bitte Fahrzeugschein und Zuordnung ausdrücklich prüfen.');return (await import('./registration.mjs')).applyRegistration(env,input,synthetic);}
    if(name==='workshop.protocol.update')return (await import('./workshop-update.mjs')).miraWorkshopUpdate(env,input,synthetic);
    if(name==='task.setDone')return (await import('../mailbox-center.mjs')).miraTaskState(env,input,synthetic);
    if(name==='order.setStatus')return (await import('./order-status.mjs')).miraSetOrderStatus(env,input,synthetic);
    if(name==='authority.file.register')return (await import('./authority-intake.mjs')).registerAuthorityDocument(env,input,synthetic);
    return name==='cloud.file.organize'?(await import('../cloud.mjs')).miraCloudFile(env,input,synthetic):
      (await import('../mailbox-center.mjs')).miraMailFolder(env,input,synthetic);
  }}));
}
tools.set('cloud.pending.organize',defineTool({risk:TOOL_RISK.confirmation,synthetic:false,
  validate:value=>validateSchema({properties:{requestId:draftId},required:['requestId']},value),
  async run(env){
    const {organizePendingDocuments,documentOrganizationStatus}=await import('../document-organization.mjs');
    const info=await documentOrganizationStatus(env);
    const result=await organizePendingDocuments(env,{limit:8});
    const reply=!('assigned' in result)?'Die Dokumentprüfung ist zurzeit pausiert.':
      (result.assigned||result.review||result.failed?'Ich habe '+result.assigned+' Dokumente zugeordnet. '+result.review+' brauchen deine Einschätzung. Fehler bei der Prüfung: '+result.failed+'.':'Es gibt keine neuen Zuordnungen oder Fehler in diesem Durchlauf.')+(info.providerState!=='ready'?' Für die KI-Prüfung fehlt eine geprüfte, freigegebene Verbindung.':'');
    return {ok:true,reply};
  }
}));
tools.set('cloud.deadlines.save',defineTool({risk:TOOL_RISK.confirmation,synthetic:true,
  validate:value=>validateSchema({properties:{requestId:draftId,fileId:draftId,sha256:digestValue,days:{type:'string',minLength:10,maxLength:3200}},required:['requestId','fileId','sha256','days']},value),
  async run(env,input,scope){return (await import('../mira/skills/document-deadlines.mjs')).saveDeadlineTasks(env,input,scope);}
}));
tools.set('order.lead.create',defineTool({risk:TOOL_RISK.confirmation,synthetic:true,
  validate:value=>validateSchema({properties:{requestId:draftId,name:{type:'string',minLength:1,maxLength:180},address:{type:'string',maxLength:600},object:{type:'string',maxLength:180},
    desiredDate:{type:'string',maxLength:80},services:{type:'string',maxLength:180},email:{type:'string',maxLength:180},phone:{type:'string',maxLength:80}},required:['name','requestId']},value),
  async run(env,input,synthetic){
    const {requestId,object,services,...source}=input;
    const order=await createOrder(env,{...source,vehicle:object??'',package:services??''},synthetic,{id:requestId});
    return {ok:true,reply:'Anfrage '+order.wg+' angelegt.',orderId:order.id};
  }
}));
const quickEntrySchema={properties:{requestId:draftId,kind:{type:'string',enum:['task','note']},title:{type:'string',maxLength:200},
  type:{type:'string',enum:['task','call','appointment','followup']},body:{type:'string',maxLength:4000},due:{type:'string',maxLength:10},
  time:{type:'string',maxLength:5},remind:{type:'boolean'},messageId:draftId,whatsappMessageId:draftId},required:['kind','requestId','body']};
tools.set('quick.entry.save',defineTool({risk:TOOL_RISK.confirmation,synthetic:true,validate:value=>validateSchema(quickEntrySchema,value),
  async run(env,input,synthetic){
    const {saveTask,saveNote}=await import('../mailbox-center.mjs');
    const result=input.kind==='task'?await saveTask(env,{...input,createId:input.requestId},Number(synthetic)):await saveNote(env,input,Number(synthetic));
    return {...result,reply:input.kind==='task'?'Aufgabe eingetragen.':'Notiz gespeichert.'};
  }
}));
tools.set('invoice.draft.fromOffer',defineTool({risk:TOOL_RISK.confirmation,synthetic:true,
  validate:value=>validateSchema({properties:businessOrder,required:Object.keys(businessOrder)},value),
  async run(env,input,synthetic){
    const order=await getOrder(env,input.orderId);
    need(order.synthetic===synthetic&&order.version===input.version&&order.offer&&!order.invoice,'Auftrag seit Vorschau geändert.',409);
    const base=order.invoiceDraft??order.offer,discountCents=base.discountCents??0;
    const lines=base.lines?.length?base.lines:[{title:base.services||'Leistung',amountCents:base.totalCents+discountCents}];
    const changed=await saveInvoiceDraft(env,order,{lines,discountCents,reason:'Aus geprüftem Angebot übernommen'});
    return {ok:true,reply:'Rechnungsentwurf '+changed.wg+' gespeichert.'};
  }
}));
export function reviewedObjectInput(name,input){
  need(Object.hasOwn(objectSchemas,name)||['quick.entry.save','invoice.draft.addLine'].includes(name),'Unbekannter Mira-Schreibweg.',404);
  return tools.get(name).validate(input);
}
export function miraObjectToolSchemas(){
  return Object.entries(objectSchemas).map(([name,schema])=>({name,inputSchema:{type:'object',additionalProperties:false,...schema}}));
}
export function runMiraObjectTool(env,name,input,context){
  need(Object.hasOwn(objectSchemas,name),'Mira-Schreibwerkzeug nicht verfügbar.',404);
  return runMiraTool(env,name,input,context);
}

export function miraReadSchemas(){
  return Object.entries(schemas).filter(([name])=>name!=='receipt.hunt'&&name!=='supplier.prepare').map(([name,schema])=>({name,inputSchema:{type:'object',additionalProperties:false,...schema}}));
}

export async function runMiraTool(env,name,input,context){
  const tool=tools.get(name);
  need(tool,'Diese Aktion ist nicht im Mira-Toolregister verfügbar.',404);
  authorizeMiraTool(tool,context);
  await assertEnabled(env,context.synthetic,toolGroup(name));
  const result=await tool.invoke(env,input,context.synthetic===true);
  need(result&&typeof result==='object'&&result.ok!==false&&result.status!=='PARTIAL'&&!result.error,'Ausführung konnte nicht bestätigt werden. Bitte den Stand prüfen.',409);
  return typeof result.reply==='string'?{...result,reply:shortSummary(result.reply)}:result;
}
