import {need,nextStep} from '../../src/domain.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {TOOL_RISK,authorizeMiraTool} from './guardrails.mjs';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const wg=/^WG-\d{6,12}$/;
const tools=new Map([
  ['order.status',{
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
  }]
]);

export async function runMiraTool(env,name,input,context){
  const tool=tools.get(name);
  need(tool,'Diese Aktion ist nicht im Mira-Toolregister verfügbar.',404);
  authorizeMiraTool(tool,context);
  return tool.run(env,tool.validate(input),context.synthetic===true);
}
