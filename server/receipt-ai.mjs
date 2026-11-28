import {createHash} from 'node:crypto';
import {assistantCredentials,completeAssistant} from './assistant.mjs';
import {ACCOUNTING_DOCUMENT_VISIBLE,validDay} from './accounting.mjs';

// Payment is read only from explicit notes on the document. It sorts the Friday
// folders and never sets a payment path or posting on its own.
export const PAYMENTS=['cash','card','transfer','unknown'];
const schema={type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:['invoice','receipt','other']},amountMinor:{type:['integer','null']},documentDate:{type:['string','null']},partner:{type:'string'},confidence:{type:'number'},warnings:{type:'array',items:{type:'string'}},payment:{type:'string',enum:PAYMENTS}},required:['kind','amountMinor','documentDate','partner','confidence','warnings','payment']};
export function parseReceiptAI(response){
 if(response?.status!=='completed')throw Error('KI-Belegprüfung ist unvollständig.');
 const raw=response.output?.flatMap(item=>item?.content??[]).filter(item=>item?.type==='output_text').map(item=>item.text).join('');
 let value;try{value=JSON.parse(raw);}catch{throw Error('KI-Belegprüfung liefert kein gültiges JSON.');}
 if(!['invoice','receipt','other'].includes(value?.kind)||value.amountMinor!==null&&(!Number.isSafeInteger(value.amountMinor)||value.amountMinor<=0||value.amountMinor>1000000000)||value.documentDate!==null&&!validDay(value.documentDate)||typeof value.partner!=='string'||typeof value.confidence!=='number'||value.confidence<0||value.confidence>1||!Array.isArray(value.warnings)||value.payment!==undefined&&!PAYMENTS.includes(value.payment))throw Error('KI-Belegprüfung enthält ungültige Werte.');
 const parsed={kind:value.kind,amountMinor:value.amountMinor,documentDate:value.documentDate,partner:value.partner.slice(0,180),confidence:value.confidence,warnings:value.warnings.slice(0,10).map(item=>String(item).slice(0,250)),payment:value.payment??'unknown'};
 return {...parsed,ready:parsed.kind!=='other'&&parsed.confidence>=0.9&&parsed.warnings.length===0&&parsed.amountMinor>0&&!!parsed.documentDate&&parsed.partner.trim().length>=5};
}
export async function reviewPendingReceipts(env,{limit=2}={}){
 const settings=await env.DB.prepare('SELECT data_approved,verified_at,api_key FROM assistant_settings WHERE id=1').first();
 if(!settings?.api_key||settings.data_approved!==1||!settings.verified_at)return {skipped:true};
 const {config}=await assistantCredentials(env),rows=(await env.DB.prepare(`SELECT d.* FROM accounting_documents d LEFT JOIN accounting_ai_reviews ai ON ai.document_id=d.id
   WHERE d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND (ai.document_id IS NULL OR ai.status='FAILED' AND ai.attempted_at<?)
   ORDER BY d.received_at DESC LIMIT ?`).bind(new Date(Date.now()-24*3600000).toISOString(),Math.min(5,Math.max(1,limit))).all()).results;
 let reviewed=0,failed=0;
 for(const doc of rows){const at=new Date().toISOString();
  const claim=await env.DB.prepare(`INSERT INTO accounting_ai_reviews(document_id,status,attempted_at) VALUES(?,'PENDING',?)
    ON CONFLICT(document_id) DO UPDATE SET status='PENDING',attempted_at=excluded.attempted_at
    WHERE accounting_ai_reviews.status='FAILED' AND accounting_ai_reviews.attempted_at<?`).bind(doc.id,at,new Date(Date.now()-24*3600000).toISOString()).run();
  if(!claim.meta.changes)continue;
  try{if(doc.mime==='application/pdf'&&!['openai','gemini'].includes(config.provider))throw Error('Dieses KI-Modell kann PDFs nicht direkt prüfen.');
   const file=await env.BUCKET.get(doc.id),bytes=file&&Buffer.from(file.body);if(!bytes||createHash('sha256').update(bytes).digest('hex')!==doc.sha256)throw Error('Originalbeleg fehlt oder Prüfsumme stimmt nicht.');
   const encoded='data:'+doc.mime+';base64,'+bytes.toString('base64');
   const content=[{type:'input_text',text:'Prüfe nur dieses Originaldokument. Ist es eine echte Rechnung oder Quittung? Auftragsbestätigungen, Angebote, Lieferscheine und Formulare sind other. Lies den Bruttobetrag in Cent, Belegdatum und Partner aus. Unklare Daten null oder leer, Unsicherheiten in warnings. Zahlungsart payment: cash nur bei ausdrücklichem Vermerk wie Bar, Barzahlung, gegeben/Rückgeld; card bei EC, Girocard, Kreditkarte oder Kartenzahlung; transfer bei Überweisung oder Zahlungsziel mit Bankverbindung; sonst unknown. Keine Steuer- oder Zahlungsentscheidung. Dateiname: '+doc.filename},doc.mime==='application/pdf'?{type:'input_file',filename:doc.filename,file_data:encoded,detail:'high'}:{type:'input_image',image_url:encoded,detail:'high'}];
   const response=await completeAssistant(env,config,{model:config.model,store:false,input:[{role:'user',content}],text:{format:{type:'json_schema',name:'receipt_check',strict:true,schema}},max_output_tokens:500});
   const result=parseReceiptAI(response);await env.DB.prepare('UPDATE accounting_ai_reviews SET status=?,result_json=?,model=? WHERE document_id=? AND attempted_at=?').bind(result.ready?'READY':'REVIEW',JSON.stringify(result),config.model,doc.id,at).run();reviewed++;
  }catch(error){await env.DB.prepare('UPDATE accounting_ai_reviews SET status=?,result_json=?,model=? WHERE document_id=? AND attempted_at=?').bind('FAILED',JSON.stringify({warnings:[String(error?.message??'KI-Fehler').slice(0,250)]}),config.model,doc.id,at).run();failed++;}
 }
 return {reviewed,failed};
}
