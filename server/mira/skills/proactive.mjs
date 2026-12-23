import {shortSummary} from '../../ai/guardrails.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {group,id,orderContext} from './shared.mjs';
import {need,berlin} from '../../../src/domain.mjs';
import {recordOperationIssue} from '../../../src/record-compat.mjs';
import {communications} from './communications.mjs';
import {sales} from './sales_leads.mjs';
import {bookingCatalog} from '../../public-booking.mjs';
import {communicationPreferences} from '../../communication-preferences.mjs';
import {compressGeminiPhoto} from '../../ai/image-compression.mjs';
import {assistantCredentials,completeAssistant} from '../../assistant.mjs';
import {suggestConversationReply} from '../../compose-ai.mjs';
import {MAIL_SMART_SQL,MAIL_CATEGORY_ELIGIBLE} from '../../mail-categories.mjs';
import {permitsMailSort} from '../../mailbox-policy.mjs';
import {sendMail} from '../../mailbox.mjs';
import {issuePortalLink} from '../../portal-access.mjs';
import {getOrder} from '../../../src/worker.mjs';

const day=86400000;
export function automationConfig(input={}){
  const modes=['off','approval','auto'];
  const reminder=input.reminder??'off',review=input.review??'off',intervals=input.intervals??{};
  need(modes.includes(reminder)&&modes.includes(review),'Unbekannte Versandoption.');
  need(intervals&&typeof intervals==='object'&&!Array.isArray(intervals)&&Object.keys(intervals).length<=100&&Object.entries(intervals).every(([k,n])=>k.length>0&&k.length<=150&&Number.isInteger(n)&&n>=1&&n<=120),'Wartungsintervall muss zwischen 1 und 120 Monaten liegen.');
  return {autoDraft:input.autoDraft===true,reminder,review,intervals};
}
export function proactiveSchema(env){
  return env.DB.prepare(`CREATE TABLE IF NOT EXISTS mira_proposals(id TEXT PRIMARY KEY,identity TEXT UNIQUE,kind TEXT NOT NULL,source TEXT NOT NULL,thread TEXT NOT NULL,
    order_id TEXT,synthetic INTEGER NOT NULL,recipient TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,details TEXT NOT NULL,created INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'pending')`).run();
}
export function orderTriggers(o,config,now){
  const result=[],start=Date.parse(o.appointment?.start),paid=Math.max(...(o.payments??[]).filter(p=>!p.cancelledAt).map(p=>Date.parse(p.at)).filter(Number.isFinite),Date.parse(o.invoice?.paidAt)||0);
  if(config.reminder!=='off'&&o.status==='Termin verbindlich'&&o.appointment?.confirmation&&start>now&&start-now<=day)result.push({kind:'reminder',stamp:o.appointment.start,title:'Terminerinnerung',message:'wir erinnern an deinen Termin am '+berlin(o.appointment.start)+' Uhr.'});
  if(config.review!=='off'&&o.source.reviewConsent&&o.status==='Bezahlt'&&paid&&now>=paid+day&&now<paid+8*day)result.push({kind:'review',stamp:String(paid),title:'Bewertungseinladung',message:'vielen Dank für deinen Auftrag. Wir freuen uns über deine Rückmeldung im Kundenportal.'});
  const key=o.source.bookingServiceId??o.source.packageId??o.source.package,months=Object.hasOwn(config.intervals,key)?config.intervals[key]:0;
  if(months&&['Erledigt','Bezahlt'].includes(o.status)&&o.source.retentionConsent&&o.completedAt){
    const due=new Date(o.completedAt),original=due.getUTCDate();due.setUTCDate(1);due.setUTCMonth(due.getUTCMonth()+months+1,0);due.setUTCDate(Math.min(original,due.getUTCDate()));
    if(now>=+due)result.push({kind:'retention',stamp:o.completedAt,title:'Folgetermin anbieten',message:'der vereinbarte Zeitraum für die nächste Wartung ist erreicht. Hier kannst du einen neuen Termin anfragen.'});
  }
  return result;
}
const keyOf=(scope,kind,source,stamp)=>JSON.stringify([scope,kind,source,stamp]);
async function add(env,scope,{identity,kind,source,thread=source,order=null,recipient,title,body,details=[]},now){
  await env.DB.prepare('INSERT OR IGNORE INTO mira_proposals(id,identity,kind,source,thread,order_id,synthetic,recipient,title,body,details,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(randomUUID(),identity,kind,source,thread,order,Number(scope),recipient,title,body,JSON.stringify(details),now).run();
}
async function configOf(env,scope){
  const {preferences}=await import('./index.mjs');return preferences(env,scope);
}
function proposalLink(env,o,kind){
  return new URL(kind==='retention'?'/book?folgeauftrag='+encodeURIComponent(o.id):'/auth/customer?returnTo='+encodeURIComponent('/kunde#'+o.id),env.PANEL_ORIGIN).href;
}
export async function collectProposals(env,now=Date.now(),scope=false){
  const prefs=await configOf(env,scope),cfg=prefs.automation;
  if(!prefs.enabled.communications||(!cfg.autoDraft&&!Object.keys(cfg.intervals).length&&cfg.review==='off'&&cfg.reminder==='off'))return;
  const {signature}=await communicationPreferences(env);
  const rows=(await env.DB.prepare("SELECT data,id,version FROM orders WHERE synthetic=? AND status IN ('Preise prüfen','Termin verbindlich','Erledigt','Bezahlt') AND json_extract(data,'$.trash.deletedAt') IS NULL").bind(Number(scope)).all()).results;
  const sources=[];
  for(const row of rows){
    const o={...JSON.parse(row.data),id:row.id,version:row.version};if(recordOperationIssue(o,'send')||!o.source?.email)continue;
    for(const trig of orderTriggers(o,cfg,now)){
      const identity=keyOf(scope,trig.kind,o.id,trig.stamp);
      const legacy=await env.DB.prepare("SELECT 1 FROM jobs WHERE order_id=? AND (kind=? OR (?='reminder' AND kind LIKE 'reminder-%' AND created_at>=?)) AND state IN ('sent','pending','unknown')").bind(o.id,trig.kind,trig.kind,o.appointment?.confirmation?.at??'').first();
      if(legacy)continue;
      await add(env,scope,{identity,kind:trig.kind,source:o.id,order:o.id,recipient:o.source.email,title:trig.title+' · '+o.wg,body:['Hallo '+o.source.name+',',trig.message,proposalLink(env,o,trig.kind),signature].filter(Boolean).join('\n\n')},now);
    }
    if(cfg.autoDraft&&o.status==='Preise prüfen'&&Date.parse(o.createdAt)>=prefs.draftSince)sources.push({kind:'lead',id:o.id,recipient:o.source.email,order:o.id,text:[o.source.requestedServices?.join(', '),o.source.note,o.source.package].filter(Boolean).join(' · '),fields:{name:o.source.name,object:o.source.vehicle,desiredDate:o.source.desiredDate}});
  }
  let failures=0;
  if(!scope){
    const pending=await env.DB.prepare("SELECT id,kind,order_id,identity FROM mira_proposals WHERE synthetic=0 AND state='pending' AND kind IN(SELECT value FROM json_each(?)) ORDER BY created LIMIT 200").bind(JSON.stringify(['reminder','review'].filter(kind=>cfg[kind]==='auto'))).all();
    for(const p of pending.results){
      const o=await getOrder(env,p.order_id);
      if(recordOperationIssue(o,'send')||!orderTriggers(o,cfg,now).some(t=>keyOf(false,t.kind,o.id,t.stamp)===p.identity)){
        await env.DB.prepare("UPDATE mira_proposals SET state='expired' WHERE id=? AND state='pending'").bind(p.id).run();
        continue;
      }
      try{await decideProposal(env,false,{id:p.id,auto:true},now);}catch{failures++;}
    }
  }
  if(cfg.autoDraft){
    const mailRows=await env.DB.prepare(`SELECT m.id,m.from_address,m.from_name,m.subject,m.text_body FROM mail_messages m
      LEFT JOIN mail_message_state s ON s.message_id=m.id
      WHERE m.synthetic=? AND m.received_at>=? AND ${permitsMailSort} AND ${MAIL_CATEGORY_ELIGIBLE} AND (${MAIL_SMART_SQL})='action'
        AND NOT EXISTS(SELECT 1 FROM mira_proposals p WHERE p.source=m.id AND p.synthetic=m.synthetic)
        AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.synthetic=m.synthetic AND lower(trim(json_extract(o.data,'$.source.email')))=lower(m.from_address)
          AND json_extract(o.data,'$.recordsRestriction.status') IN ('blocked','anonymized'))
      ORDER BY m.received_at LIMIT 8`).bind(Number(scope),new Date(prefs.draftSince).toISOString()).all();
    for(const mail of mailRows.results)sources.push({kind:'email',id:mail.id,recipient:mail.from_address,text:mail.subject+'\n'+mail.text_body,fields:{name:mail.from_name}});
    const audio=(await env.DB.prepare("SELECT m.id,m.conversation_key,m.sender_phone,m.profile_name,t.transcript FROM mira_audio_transcripts t JOIN whatsapp_messages m ON m.id=t.message_id WHERE m.synthetic=? AND t.state='done' AND t.updated_at>=? AND NOT EXISTS(SELECT 1 FROM mira_proposals p WHERE p.source=m.id) ORDER BY t.updated_at LIMIT 8").bind(Number(scope),new Date(prefs.draftSince).toISOString()).all()).results;
    for(const a of audio)if(!env.WHATSAPP_REVIEW_MODE||env.WHATSAPP_REVIEW_MODE==='false')sources.push({kind:'whatsapp',id:a.id,thread:a.conversation_key,recipient:a.sender_phone,text:a.transcript,fields:{name:a.profile_name}});
    let generated=0;
    for(const source of sources){
      const identity=keyOf(scope,source.kind,source.id,'');
      if(!source.text||await env.DB.prepare('SELECT 1 FROM mira_proposals WHERE identity=?').bind(identity).first())continue;
      if(generated++>=4)break;
      const fields=source.kind==='lead'?source.fields:await communications.find(s=>s.name==='extract_booking_data_from_thread').execute(env,{channel:source.kind,messageId:source.id},scope);
      const slots=[];
      for(let d=0;d<7&&slots.length<2;d++){
        const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date(now+d*day));
        const available=await sales.find(s=>s.name==='suggest_free_slots').execute(env,{day:date,duration:60},scope);slots.push(...available.slots.slice(0,2-slots.length));
      }
      const reply=await suggestConversationReply(env,{channel:source.kind==='whatsapp'?'whatsapp':'email',style:{freundlich:'friendly',knapp:'short',sachlich:'professional'}[prefs.tone],draft:'Anrede: '+prefs.salutation,messages:[{from:'customer',text:source.text}],context:[fields,...slots]},scope);
      await add(env,scope,{identity,kind:source.kind,source:source.id,thread:source.thread??source.id,order:source.order,recipient:source.recipient,title:'Antwortvorschlag · '+(fields.name||source.recipient),body:[reply.text,source.kind==='whatsapp'?'':signature].filter(Boolean).join('\n\n'),details:[...Object.values(fields).filter(Boolean),...slots.map(s=>berlin(s)+' Uhr')]},now);
    }
  }
  if(failures)throw Error('Einzelne Vorschläge erfordern eine Prüfung.');
}
async function permittedReply(env,messageId,scope){
  return env.DB.prepare(`SELECT 1 FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id
    WHERE m.id=? AND m.synthetic=? AND ${permitsMailSort} AND ${MAIL_CATEGORY_ELIGIBLE} AND (${MAIL_SMART_SQL})='action'
    AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.synthetic=m.synthetic AND lower(trim(json_extract(o.data,'$.source.email')))=lower(m.from_address)
      AND json_extract(o.data,'$.recordsRestriction.status') IN ('blocked','anonymized'))`).bind(messageId,Number(scope)).first();
}
export async function listProposals(env,scope,{thread='',kinds=[]}={}){
  const rows=await env.DB.prepare("SELECT id,kind,order_id AS orderId,source,thread,recipient,title,body,details FROM mira_proposals WHERE synthetic=? AND state='pending' AND (?='' OR thread=?) AND (?='[]' OR kind IN(SELECT value FROM json_each(?))) ORDER BY created DESC LIMIT 50").bind(Number(scope),thread,thread,JSON.stringify(kinds),JSON.stringify(kinds)).all();
  const visible=[];
  const prefs=await configOf(env,scope);
  if(!prefs.enabled.communications)return visible;
  for(const row of rows.results){
    if(row.orderId){
      const o=await getOrder(env,row.orderId);
      if(o.synthetic!==scope||recordOperationIssue(o,'send')||o.source.email!==row.recipient)continue;
      if(['retention','review','reminder'].includes(row.kind)&&!orderTriggers(o,prefs.automation,Date.now()).some(t=>t.kind===row.kind))continue;
    }
    if(['email','whatsapp','lead'].includes(row.kind)&&!prefs.automation.autoDraft)continue;
    if(row.kind==='email'&&!await permittedReply(env,row.source,scope))continue;
    visible.push({...row,details:JSON.parse(row.details)});
  }
  return visible;
}
export async function decideProposal(env,scope,input,now=Date.now()){
  const p=await env.DB.prepare("SELECT * FROM mira_proposals WHERE id=? AND synthetic=? AND state='pending'").bind(input.id,Number(scope)).first();
  need(p,'Vorschlag wurde bereits bearbeitet.',409);
  if(input.discard){
    const changed=await env.DB.prepare("UPDATE mira_proposals SET state='discarded' WHERE id=? AND state='pending'").bind(p.id).run();
    need(changed.meta.changes===1,'Vorschlag bereits in Bearbeitung.',409);return {ok:true};
  }
  const prefs=await configOf(env,scope);
  need(prefs.enabled.communications,'Kommunikation ist deaktiviert.',409);
  const body=input.body??p.body;need(typeof body==='string'&&body.trim()&&body.length<=5000,'Nachrichtentext prüfen.');
  const order=p.order_id?await getOrder(env,p.order_id):null;
  if(order)need(order.synthetic===scope&&!recordOperationIssue(order,'send')&&order.source.email===p.recipient,'Auftragskontakt wurde geändert.',409);
  if(['reminder','review','retention'].includes(p.kind)){
    need(order&&orderTriggers(order,prefs.automation,now).some(t=>keyOf(scope,t.kind,order.id,t.stamp)===p.identity),'Anlass des Vorschlags ist nicht mehr aktuell.',409);
    if(input.auto)need(prefs.automation[p.kind]==='auto','Automatik deaktiviert.',409);
  }else need(prefs.automation.autoDraft,'Automatische Entwürfe deaktiviert.',409);
  need(!scope,'Im Testbereich ist kein Kundenversand möglich.',409);
  if(p.kind==='email')need(await permittedReply(env,p.source,scope),'Nachricht oder Postfachfreigabe geändert.',409);
  const claim=await env.DB.prepare("UPDATE mira_proposals SET state='sending',body=? WHERE id=? AND state='pending'").bind(body,p.id).run();need(claim.meta.changes,'Vorschlag bereits in Bearbeitung.',409);
  try{
    let delivery;
    if(p.kind==='whatsapp'){
      const {sendMiraWhatsApp}=await import('../../whatsapp.mjs');
      delivery=await sendMiraWhatsApp(env,{sourceMessageId:p.source,conversationKey:p.thread,requestId:p.id,body,confirmed:true},false);
    }else{
      let outbound=body;
      if(['review','reminder','retention'].includes(p.kind)&&body.includes(proposalLink(env,order,p.kind))){
        const link=await issuePortalLink(env,order);outbound=body.replace(proposalLink(env,order,p.kind),link.url+(p.kind==='retention'?'?ziel=folgetermin':''));
      }
      delivery=await sendMail(env,{requestId:p.id,orderId:p.order_id,replyTo:p.kind==='email'?p.source:null,to:p.recipient,subject:p.title,text:outbound,confirmed:true},null,{expectedOrderVersion:order?.version??null});
    }
    need(delivery?.ok===true&&delivery.status!=='PARTIAL','Der Versand wurde nicht vollständig bestätigt. Bitte den Versandstatus prüfen.',409);
    await env.DB.batch([
      env.DB.prepare("UPDATE mira_proposals SET state='sent' WHERE id=?").bind(p.id),
      env.DB.prepare('INSERT INTO mira_read_log(skill,skill_group,synthetic,created_at,outcome) VALUES(?,?,?,?,?)')
        .bind(p.kind==='retention'?'retention_follow_up':['review','reminder'].includes(p.kind)?'appointment_and_review_automation':'auto_draft_queue','communications',Number(scope),new Date(now).toISOString(),'Nachricht versendet')
    ]);
  }catch(error){await env.DB.prepare("UPDATE mira_proposals SET state='unknown' WHERE id=?").bind(p.id).run();throw error;}
  return {ok:true};
}
const comm=group('communications'),ops=group('operations_calendar');
export const proactiveSkills=[
  comm('auto_draft_queue','read',{},async(env,_p,scope)=>({items:await listProposals(env,scope,{kinds:['lead','email','whatsapp']})})),
  comm('retention_follow_up','read',{},async(env,_p,scope)=>({items:await listProposals(env,scope,{kinds:['retention']})})),
  comm('appointment_and_review_automation','read',{},async(env,_p,scope)=>({items:await listProposals(env,scope,{kinds:['reminder','review']})})),
  ops('act_and_report','read',{},async(env,_input,scope)=>{
    const {miraAuditList}=await import('../../ai/audit-log.mjs');
    const {actions}=await miraAuditList(env,scope);
    return {items:actions.map(action=>({title:action.summary||action.skill||action.tool,detail:action.undoneAt?'Rückgängig gemacht':action.reversible?'Rückgängig verfügbar':'Protokolliert',actionId:action.id}))};
  }),
  ops('analyze_intake_media','write',{orderId:id,assetId:id},async(env,p,scope)=>{
    const o=await orderContext(env,p.orderId,scope);
    const asset=await env.DB.prepare("SELECT id,mime,hash FROM assets WHERE order_id=? AND id=? AND kind IN ('photo','booking','gallery')").bind(o.id,p.assetId).first();
    need(asset&&['image/png','image/jpeg','image/webp'].includes(asset.mime),'Kein Auftragsfoto gefunden.',404);
    const catalog=await bookingCatalog(env),options=(await configOf(env,scope)).options;
    const items=[...catalog.services.map(s=>({id:s.id,name:s.name})),...options.filter(item=>!item.service||item.service===(o.source.bookingServiceId??o.source.packageId)).map(item=>({id:'option:'+item.id,name:item.title}))];
    const {row,config}=await assistantCredentials(env,'vision');need(row.data_approved&&row.verified_at&&(!scope||env.ASSISTANT_ADAPTERS?.analyze),'Bildanalyse nicht freigegeben.',409);
    const key=createHash('sha256').update(JSON.stringify(['intake',scope,asset.hash,items,config.model,row.updated_at])).digest('hex');
    const cached=await env.DB.prepare('SELECT result FROM mira_vision_cache WHERE key=? AND result!=?').bind(key,'').first();
    let result;
    if(cached)result=JSON.parse(cached.result);
    else{
      const file=await env.BUCKET.get(asset.id);need(file&&createHash('sha256').update(file.body).digest('hex')===asset.hash,'Bild ist nicht verfügbar.',409);
      const photo=await compressGeminiPhoto(Buffer.from(file.body),asset.mime);
      const response=await completeAssistant(env,config,{input:[{role:'system',content:'Beschreibe ausschließlich sichtbaren Zustand auf Deutsch. Empfehle nur passende Leistungs-IDs aus dem Katalog. Keine Diagnose oder Preiszusage.'},{role:'user',content:[{type:'input_text',text:JSON.stringify(items)},{type:'input_image',image_url:'data:image/jpeg;base64,'+photo.toString('base64')}]}],text:{format:{type:'json_schema',name:'intake',strict:true,schema:{type:'object',properties:{summary:{type:'string'},ids:{type:'array',items:{type:'string'}}},required:['summary','ids'],additionalProperties:false}}},max_output_tokens:500});
      result=JSON.parse(response.output.flatMap(r=>r.content??[]).find(x=>x.type==='output_text').text);
      need(typeof result.summary==='string'&&result.summary.trim()&&Array.isArray(result.ids)&&result.ids.every(id=>items.some(s=>s.id===id)),'Unbekannte Empfehlung.',502);
      await env.DB.prepare('INSERT OR REPLACE INTO mira_vision_cache VALUES(?,?,?)').bind(key,Date.now(),JSON.stringify(result)).run();
    }
    const note=[shortSummary(result.summary),...result.ids.map(id=>items.find(s=>s.id===id).name)].join('\n').slice(0,900);
    return {tool:'workshop.protocol.update',input:{orderId:o.id,version:o.version,kind:'intake',note},summary:'Fotoanalyse in den Annahmeentwurf übernehmen',details:[o.wg,note]};
  })
];
