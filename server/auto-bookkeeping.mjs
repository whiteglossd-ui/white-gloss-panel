import {randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {bookData,lastPeriod,lastResolution} from './bookkeeping-data.mjs';
import {datevConfig,datevLine,fiscalContains} from './datev.mjs';

const allowed=new Set(['RENT','CLEANING_SUPPLIES']);
export async function saveAutoRule(env,data,input){
  need(allowed.has(input.ruleKey),'Automatikregel ist nicht verfügbar.');need(data.settings,'DATEV-Einstellungen zuerst festlegen.',409);
  const config=datevConfig(data.settings),enabled=input.enabled===true;
  const side=String(input.side??''),account=String(input.account??''),counter=String(input.counter??''),tax=String(input.tax??'');
  if(enabled)datevLine({amount:100,side,account,counter,tax,date:config.yearStart,reference:'TEST',text:'Regelpruefung'},config,config.yearStart.slice(0,7));
  const previous=await env.DB.prepare('SELECT MAX(version) version FROM book_auto_rules WHERE rule_key=?').bind(input.ruleKey).first(),commandId=randomUUID(),id=randomUUID(),at=new Date().toISOString();
  try{await env.DB.batch([
    env.DB.prepare('INSERT INTO book_commands VALUES(?,?,?,?,?)').bind(commandId,data.version,at,'auto-rule','Automatikregel ausdrücklich durch Betreiber '+(enabled?'aktiviert':'deaktiviert')),
    env.DB.prepare('INSERT INTO book_auto_rules VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,commandId,input.ruleKey,Number(previous?.version??0)+1,enabled?1:0,side,account,counter,tax,at)
  ]);}catch(error){if(String(error?.message).includes('BOOK_STALE'))throw new AppError('Finanzstand wurde geändert. Bitte neu laden.',409);throw error;}
  return Response.json({ok:true,id});
}
function candidate(data,rule,source){
  if(source.kind!=='bank'||source.status!=='completed'||source.side!=='debit'||source.currency!=='EUR'||!source.date||source.date<rule.created_at.slice(0,10)||source.missing||!source.classification?.documentId)return null;
  if(lastPeriod(data,source.date.slice(0,7))?.kind==='close'||lastResolution(data,source.key)||data.matches.some(m=>m.bank_key===source.key))return null;
  const doc=data.sources.find(s=>s.key==='document:'+source.classification.documentId);
  if(!doc||doc.category!==rule.rule_key||doc.revision<1||doc.amount!==source.amount||!['QONTO_TRANSFER','QONTO_CARD'].includes(doc.paymentPath)||doc.missing||lastResolution(data,doc.key))return null;
  const bank=data.bank.find(r=>r.revision_id===source.revision),month=source.date.slice(0,7);
  if(!bank||!fiscalContains(datevConfig(data.settings),source.date))return null;
  return {doc,bank,month};
}
export async function autoBookConfiguredMatches(env,{limit=10}={}){
  const rules=(await env.DB.prepare('SELECT * FROM book_auto_rules r WHERE version=(SELECT MAX(version) FROM book_auto_rules WHERE rule_key=r.rule_key) AND enabled=1 ORDER BY rule_key').all()).results;
  if(!rules.length)return {skipped:true};let posted=0;
  for(let attempt=0;attempt<Math.min(limit,10);attempt++){
    const data=await bookData(env);if(!data.settings)break;let chosen=null;
    for(const source of data.sources){if(chosen)break;for(const rule of rules){const match=candidate(data,rule,source);if(match){const job=await env.DB.prepare("SELECT status FROM accounting_bank_attachment_jobs WHERE bank_revision_id=? AND document_id=?").bind(source.revision,match.doc.id).first();if(job?.status==='ACCEPTED'){chosen={source,rule,...match};break;}}}}
    if(!chosen)break;
    const {source,rule,doc,bank,month}=chosen,config=datevConfig(data.settings);
    const reference='AUTO'+doc.id.replaceAll('-','').slice(0,12),line=datevLine({amount:source.amount,side:rule.side,account:rule.account,counter:rule.counter,tax:rule.tax,date:source.date,reference,text:'Beleg '+rule.rule_key+' '+reference},config,month);
    const commandId=randomUUID(),at=new Date().toISOString(),note='Automatisch nach Betreiberregel '+rule.id+'; Beleg '+doc.id+' und Qonto '+bank.provider_id;
    try{await env.DB.batch([
      env.DB.prepare('INSERT INTO book_commands VALUES(?,?,?,?,?)').bind(commandId,data.version,at,'auto-post',note),
      env.DB.prepare('INSERT INTO book_matches VALUES(?,?,?,?,?,?,?,?,?,?)').bind(randomUUID(),commandId,source.key,source.revision,month,source.amount,null,null,0,note),
      env.DB.prepare("INSERT INTO book_resolutions(command_id,source_key,source_hash,month,kind,reason) VALUES(?,?,?,?,'post',?)").bind(commandId,source.key,source.hash,month,note),
      env.DB.prepare('INSERT INTO book_entries VALUES(?,(SELECT id FROM book_resolutions WHERE command_id=? AND source_key=?),?,?,NULL)').bind(randomUUID(),commandId,source.key,month,JSON.stringify({...line,profile:{advisor:config.advisor,client:config.client,chart:config.chart,length:config.length,yearStart:config.yearStart}})),
      env.DB.prepare("INSERT INTO book_resolutions(command_id,source_key,source_hash,month,kind,reason) VALUES(?,?,?,?,'exclude',?)").bind(commandId,doc.key,doc.hash,month,'Beleg bereits mit Bankbuchung '+source.key+' enthalten')
    ]);posted++;}catch(error){if(String(error?.message).includes('BOOK_STALE'))continue;throw error;}
  }
  return {posted};
}
