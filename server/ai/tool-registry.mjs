import {need,nextStep} from '../../src/domain.mjs';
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
        return {ok:true,alreadyApplied:true,orderId:order.id,totalCents:billedTotalCents(order)};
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
      return {ok:true,orderId:changed.id,totalCents:billedTotalCents(changed)};
    }
  })]
]);

export async function runMiraTool(env,name,input,context){
  const tool=tools.get(name);
  need(tool,'Diese Aktion ist nicht im Mira-Toolregister verfügbar.',404);
  authorizeMiraTool(tool,context);
  return tool.invoke(env,input,context.synthetic===true);
}
