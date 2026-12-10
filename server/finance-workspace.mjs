import {need} from '../src/domain.mjs';
import {inputFor} from './password-auth.mjs';
import {qontoAccess,qontoJSON} from './qonto.mjs';
import {listBankTransactions,bankReview,autoLinkBankDocumentsDetailed} from './bank-accounting.mjs';
import {reviewPendingReceipts} from './receipt-ai.mjs';
import {ACCOUNTING_DOCUMENT_VISIBLE} from './accounting.mjs';
import {permitsReceiptAutomation} from './mailbox-policy.mjs';
import {triageReceipts} from './finance-triage.mjs';

const reply=value=>Response.json(value,{headers:{'Cache-Control':'no-store'}});
const period=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
const cache=new WeakMap();
const berlinDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const monthsThrough=month=>{
  const [year,index]=month.split('-').map(Number);
  return Array.from({length:8},(_,offset)=>new Date(Date.UTC(year,index-8+offset,1)).toISOString().slice(0,7));
};

async function balance(env,config){
  const hit=cache.get(env);
  if(hit?.organization===config.qontoOrganizationId&&hit.expires>Date.now())return hit.balance;
  const {organization}=await qontoJSON(config,'/v2/organization');
  need(organization?.id===config.qontoOrganizationId&&Array.isArray(organization.bank_accounts),'Kontostand nicht verfügbar.',502);
  const accounts=config.qontoAccounts??[],amounts=accounts.map(a=>organization.bank_accounts.find(b=>b.iban===a.iban));
  const result=amounts.length&&amounts.every(account=>Number.isSafeInteger(account?.balance_cents)&&(!account.currency||account.currency==='EUR'))
    ?amounts.reduce((sum,a)=>sum+a.balance_cents,0):null;
  cache.set(env,{organization:config.qontoOrganizationId,expires:Date.now()+60_000,balance:result});
  return result;
}

const currentRevisions=`r.revision_id=(SELECT MAX(x.revision_id) FROM accounting_bank_revisions x
  WHERE x.organization_id=r.organization_id AND x.account_iban=r.account_iban AND x.provider_id=r.provider_id)`;
const bankExtras=`json_extract(r.raw_json,'$.attachment_required') attachment_required,
  MAX(COALESCE(json_array_length(r.raw_json,'$.attachment_ids'),0),COALESCE(json_array_length(r.raw_json,'$.attachments'),0)) attachment_count,
  (SELECT e.action FROM accounting_bank_events e WHERE e.bank_revision_id=r.revision_id AND e.action IN ('RECEIPT_NOT_REQUIRED','RECEIPT_REQUIRED') ORDER BY e.id DESC LIMIT 1) receipt_decision,
  json_extract(ai.result_json,'$.netMinor') net_minor,json_extract(ai.result_json,'$.taxMinor') vat_minor`;

async function configuredLedger(env){
  const rows=(await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('qontoOrganizationId','qontoAccounts')").all()).results;
  const config=Object.fromEntries(rows.map(row=>[row.key,JSON.parse(row.value)]));
  return {id:config.qontoOrganizationId??null,ibans:JSON.stringify((config.qontoAccounts??[]).map(a=>a.iban))};
}
export async function ledgerSnapshot(env,from,to){
  const ledger=await configuredLedger(env);
  const totals=await env.DB.prepare(`SELECT COALESCE(SUM(CASE WHEN r.side='credit' THEN r.amount_minor ELSE 0 END),0) income,
    COALESCE(SUM(CASE WHEN r.side='debit' THEN r.amount_minor ELSE 0 END),0) expenses
    FROM accounting_bank_revisions r LEFT JOIN accounting_bank_classifications c ON c.id=(SELECT id FROM accounting_bank_classifications
      WHERE bank_revision_id=r.revision_id ORDER BY version DESC LIMIT 1)
    WHERE r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?)) AND r.status='completed' AND r.currency='EUR'
      AND COALESCE(c.category,'') NOT IN ('TRANSFER_IN','TRANSFER_OUT','PRIVATE_CONTRIBUTION','PRIVATE_WITHDRAWAL')
      AND r.settled_at>=? AND r.settled_at<? AND ${currentRevisions}`).bind(ledger.id,ledger.ibans,from,to).first();
  return {...totals,connected:Boolean(ledger.id),result:totals.income-totals.expenses};
}
async function overview(env){
  const month=period(),months=monthsThrough(month),ledger=await configuredLedger(env);
  const rows=(await env.DB.prepare(`SELECT r.side,r.amount_minor,r.settled_at,r.currency,c.category
    FROM accounting_bank_revisions r LEFT JOIN accounting_bank_classifications c ON c.id=(SELECT id FROM accounting_bank_classifications WHERE bank_revision_id=r.revision_id ORDER BY version DESC LIMIT 1)
    WHERE r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?)) AND r.status='completed' AND r.currency='EUR'
      AND r.settled_at>=? AND ${currentRevisions}`).bind(ledger.id,ledger.ibans,months[0]+'-01').all()).results;
  const timeline=new Map(months.map(month=>[month,{month,income:0,expenses:0}]));
  for(const row of rows){
    if(['TRANSFER_IN','TRANSFER_OUT','PRIVATE_CONTRIBUTION','PRIVATE_WITHDRAWAL'].includes(row.category))continue;
    const when=new Date(row.settled_at);
    if(!Number.isFinite(+when))continue;
    const bucket=timeline.get(berlinDay.format(when).slice(0,7));
    if(bucket)bucket[row.side==='credit'?'income':'expenses']+=row.amount_minor;
  }
  const {income,expenses}=timeline.get(month);
  const done=await env.DB.prepare(`SELECT COUNT(DISTINCT r.revision_id) AS count FROM accounting_bank_events e
    JOIN accounting_bank_revisions r ON r.revision_id=e.bank_revision_id
    JOIN accounting_bank_attachment_jobs j ON j.bank_revision_id=r.revision_id AND j.status='ACCEPTED'
    WHERE r.organization_id=? AND e.action='AUTO_MATCHED' AND substr(e.at,1,7)=?`).bind(ledger.id,month).first();
  let current=null;
  try{current=await balance(env,await qontoAccess(env));}catch{/* No balance is more accurate than a reconstructed or stale balance. */}
  return {month,balance:current,income,expenses,result:income-expenses,trend:ledger.id?[...timeline.values()]:[],autoLinked:done.count};
}
async function listLedger(env){
  const ledger=await configuredLedger(env),{items}=await listBankTransactions(env,ledger);
  if(!items.length)return {items};
  const data=(await env.DB.prepare(`SELECT r.revision_id,${bankExtras} FROM accounting_bank_revisions r
    LEFT JOIN accounting_bank_classifications c ON c.id=(SELECT id FROM accounting_bank_classifications WHERE bank_revision_id=r.revision_id ORDER BY version DESC LIMIT 1)
    LEFT JOIN accounting_ai_reviews ai ON ai.document_id=c.document_id
    WHERE r.revision_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(items.map(item=>item.revisionId))).all()).results;
  const extras=new Map(data.map(row=>[row.revision_id,row]));
  return {items:items.map(item=>({...item,...extras.get(item.revisionId)}))};
}
export async function radar(env){
  const ledger=await configuredLedger(env);
  const review=await env.DB.prepare(`SELECT COUNT(*) n FROM accounting_documents d LEFT JOIN accounting_ai_reviews a ON a.document_id=d.id
    WHERE d.synthetic=0 AND NOT EXISTS(SELECT 1 FROM accounting_events e WHERE e.document_id=d.id AND e.action='NON_FINANCIAL')
    AND COALESCE((SELECT category FROM accounting_classifications WHERE document_id=d.id ORDER BY version DESC LIMIT 1),'UNCLEAR')='UNCLEAR'
    AND NOT EXISTS(SELECT 1 FROM accounting_bank_classifications c WHERE c.document_id=d.id)
    AND (a.status IN ('READY','REVIEW','FAILED') OR julianday(d.received_at)<julianday('now','-1 day'))`).first();
  const linked=`LEFT JOIN accounting_bank_classifications c ON c.id=(SELECT id FROM accounting_bank_classifications WHERE bank_revision_id=r.revision_id ORDER BY version DESC LIMIT 1)`;
  const scoped=`r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?)) AND ${currentRevisions}`;
  const missing=await env.DB.prepare(`SELECT COUNT(*) n FROM accounting_bank_revisions r ${linked}
    WHERE ${scoped} AND r.status='completed' AND r.side='debit' AND r.amount_minor>0 AND c.document_id IS NULL
    AND COALESCE(c.category,'UNCLEAR') NOT IN ('TRANSFER_OUT','PRIVATE_WITHDRAWAL')
    AND COALESCE(json_extract(r.raw_json,'$.attachment_required'),1)!=0
    AND MAX(COALESCE(json_array_length(r.raw_json,'$.attachment_ids'),0),COALESCE(json_array_length(r.raw_json,'$.attachments'),0))=0
    AND COALESCE((SELECT action FROM accounting_bank_events WHERE bank_revision_id=r.revision_id AND action IN ('RECEIPT_NOT_REQUIRED','RECEIPT_REQUIRED') ORDER BY id DESC LIMIT 1),'')!='RECEIPT_NOT_REQUIRED'`).bind(ledger.id,ledger.ibans).first();
  const alerts=(await env.DB.prepare(`SELECT r.revision_id id,r.label,r.provider_updated_at at,r.amount_minor amount,r.currency FROM accounting_bank_revisions r
    WHERE ${scoped} AND NOT EXISTS(SELECT 1 FROM accounting_bank_events e WHERE e.bank_revision_id=r.revision_id AND e.action='DECLINE_REVIEWED') AND r.status='declined' AND julianday(r.provider_updated_at)>=julianday('now','-1 day')
    ORDER BY r.provider_updated_at DESC LIMIT 100`).bind(ledger.id,ledger.ibans).all()).results;
  return {review:review?.n??0,missing:missing?.n??0,alerts};
}
async function receiptDecision(env,input){
  const revision=Number(input.revisionId),ledger=await configuredLedger(env);
  need(Number.isSafeInteger(revision)&&revision>0&&typeof input.required==='boolean','Ungültiger Belegstatus.');
  const result=await env.DB.prepare(`INSERT INTO accounting_bank_events(bank_revision_id,at,actor,action,payload)
    SELECT r.revision_id,?,'owner',?,'{}' FROM accounting_bank_revisions r WHERE r.revision_id=?
    AND r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?)) AND ${currentRevisions}`)
    .bind(new Date().toISOString(),input.required?'RECEIPT_REQUIRED':'RECEIPT_NOT_REQUIRED',revision,ledger.id,ledger.ibans).run();
  need(result.meta.changes===1,'Umsatz nicht verfügbar oder geändert.',409);
  return {ok:true};
}
export async function handleFinanceWorkspace(env,request,isOwner){
  need(isOwner,'Nur für den Betreiber vorgesehen.',403);
  const url=new URL(request.url),path=url.pathname.slice('/api/finance/'.length);
  if(request.method==='GET'){
    if(path==='receipt-status'){
      const assistant=await env.DB.prepare("SELECT provider,verified_at,data_approved FROM assistant_settings WHERE id=1").first();
      const last=await env.DB.prepare("SELECT MAX(attempted_at) at FROM accounting_ai_reviews WHERE status IN ('READY','REVIEW')").first();
      const mail=await env.DB.prepare(`SELECT COUNT(*) n FROM mailbox_accounts a LEFT JOIN mailbox_automation_policy p ON p.account_id=a.id
        WHERE a.sync_approved=1 AND a.imap_verified_at IS NOT NULL AND COALESCE(p.receipt_scan,1)=1 AND COALESCE(p.private_mode,0)=0`).first();
      return reply({active:assistant?.provider==='gemini'&&assistant?.data_approved===1&&Boolean(assistant.verified_at),mailboxes:mail.n,lastRun:last.at});
    }
    if(path==='radar')return reply(url.searchParams.get('test')==='true'?{review:0,missing:0,alerts:[]}:await radar(env));
    if(path==='ledger')return reply(url.searchParams.get('test')==='true'?{items:[]}:await listLedger(env));
    if(path==='overview')return reply(url.searchParams.get('test')==='true'?{month:period(),trend:[],autoLinked:0}:await overview(env));
  }
  if(request.method==='POST'){
    const input=await inputFor(env,request),scope=Number(url.searchParams.get('test')==='true');
    if(path==='alerts/review'&&!scope){
      need(Array.isArray(input.ids)&&input.ids.length>0&&input.ids.length<=100&&input.ids.every(id=>Number.isSafeInteger(id)&&id>0),'Warnungen ungültig.');
      const ledger=await configuredLedger(env);
      await env.DB.prepare(`INSERT INTO accounting_bank_events(bank_revision_id,at,actor,action,payload)
        SELECT r.revision_id,?,'owner','DECLINE_REVIEWED','{}' FROM accounting_bank_revisions r
        WHERE r.organization_id=? AND r.account_iban IN (SELECT value FROM json_each(?))
        AND r.status='declined' AND r.revision_id IN (SELECT value FROM json_each(?))
        AND NOT EXISTS(SELECT 1 FROM accounting_bank_events e WHERE e.bank_revision_id=r.revision_id AND e.action='DECLINE_REVIEWED')`)
        .bind(new Date().toISOString(),ledger.id,ledger.ibans,JSON.stringify(input.ids)).run();
      return reply({ok:true});
    }
    if(path==='receipt-check'&&!scope){
      need(/^[a-f0-9-]{36}$/i.test(input.documentId??''),'Beleg nicht gefunden.');
      await reviewPendingReceipts(env,{documentId:input.documentId,limit:1});
      const row=await env.DB.prepare(`SELECT a.status,a.result_json,a.attempted_at FROM accounting_ai_reviews a JOIN accounting_documents d ON d.id=a.document_id
        WHERE d.id=? AND d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}`).bind(input.documentId).first();
      need(row,'Beleg ist nicht zur KI-Prüfung freigegeben.',409);
      const review={status:row.status,...JSON.parse(row.result_json)};
      need(row.status!=='PENDING','Der Beleg wird bereits geprüft.',409);
      need(row.status!=='FAILED',review.warnings?.[0]??'Prüfung fehlgeschlagen.',422);
      let autoLinked=[];
      if(row.status==='READY'){
        try{
          const auto=await autoLinkBankDocumentsDetailed(env,await qontoAccess(env));
          autoLinked=auto.linked.filter(item=>item.documentId===input.documentId);
        }catch{/* Qonto not connected or optional */}
      }
      const matches=autoLinked.length?[]:(await bankReview(env)).filter(item=>item.documents.length===1&&item.documents[0].id===input.documentId);
      return reply({review,matches,autoLinked,checkedAt:row.attempted_at});
    }
    if(path==='triage'){
      need(input.documentId===undefined||/^[a-f0-9-]{36}$/i.test(input.documentId),'Beleg nicht gefunden.');
      need(input.ignore!==true||Boolean(input.documentId),'Bitte den Beleg zum Ignorieren auswählen.');
      const triage=await triageReceipts(env,{scope,documentId:input.documentId,ignore:input.ignore===true,authorityConfirmed:input.authorityConfirmed===true,limit:30});
      if(!scope&&!input.documentId)await reviewPendingReceipts(env,{limit:4,retryLegacy:true});
      return reply(triage);
    }
    if(path==='receipt-decision'&&!scope)return reply(await receiptDecision(env,input));
  }
  return Response.json({error:'Funktion nicht gefunden.'},{status:404});
}
