import {need} from '../../../src/domain.mjs';
import {group,id,string,choice,integer,agingOrders} from './shared.mjs';
import {communicationPreferences} from '../../communication-preferences.mjs';
import {previewDraftAction} from '../../ai/draft-actions.mjs';
import {listMessages,listQuery,threadMessages} from '../../mailbox-center.mjs';
import {permitsMailSort} from '../../mailbox-policy.mjs';
import {readCustomerRecord} from '../../customer-record.mjs';
const skill=group('communications');
export const communications=[
  skill('get_unread_action_inbox','read',{},async(env,_input,scope)=>{
    const query=listQuery(new URLSearchParams({smart:'action',folder:'INBOX',filter:'unread',limit:'12'}));
    const {total,messages}=await listMessages(env,Number(scope),{...query,automation:true});
    return {total,messages:messages.map(m=>({id:m.id,subject:m.subject,sender:m.fromName??m.from_name}))};
  }),
  skill('summarize_customer_history','read',{customerId:id},async(env,{customerId},scope)=>{
    const allowed=await env.DB.prepare("SELECT id FROM customers WHERE id=? AND synthetic=? AND COALESCE(json_extract(data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')").bind(customerId,Number(scope)).first();
    need(allowed,'Kundenakte nicht verfügbar.',404);
    const {record}=await readCustomerRecord(env,customerId);
    const recent=record.messages.slice(0,24),ids=recent.filter(m=>m.channel==='E-Mail').map(m=>m.id);
    const allowedMail=new Set((await env.DB.prepare('SELECT m.id FROM mail_messages m WHERE m.synthetic=? AND m.id IN (SELECT value FROM json_each(?)) AND '+permitsMailSort).bind(Number(scope),JSON.stringify(ids)).all()).results.map(m=>m.id));
    return {orders:record.orders,messages:recent.filter(m=>m.channel!=='E-Mail'||allowedMail.has(m.id)).slice(0,12)};
  }),
  skill('extract_booking_data_from_thread','read',{channel:choice('email','whatsapp'),messageId:id},async(env,p,scope)=>{
    const sql=p.channel==='email'?"SELECT m.id,m.account_id,m.message_id_hash,text_body body,from_name name,from_address email FROM mail_messages m WHERE id=? AND synthetic=? AND direction='INBOUND' AND folder NOT IN ('Spam','Trash') AND "+permitsMailSort:"SELECT body,conversation_key,sent_at,profile_name name,sender_phone phone FROM whatsapp_messages WHERE id=? AND synthetic=? AND inbox_incoming=1";
    const row=await env.DB.prepare(sql).bind(p.messageId,Number(scope)).first();
    need(row,'Nachricht nicht verfügbar.',404);
    const texts=p.channel==='email'?(await threadMessages(env,row,Number(scope))).filter(m=>m.direction==='INBOUND').map(m=>m.text_body):
      (await env.DB.prepare("SELECT COALESCE(NULLIF(m.body,''),t.transcript) body FROM whatsapp_messages m LEFT JOIN mira_audio_transcripts t ON t.message_id=m.id AND t.state='done' WHERE m.synthetic=? AND m.conversation_key=? AND m.inbox_incoming=1 AND m.sent_at<=? AND message_type!='reaction' ORDER BY sent_at DESC LIMIT 10").bind(Number(scope),row.conversation_key,row.sent_at).all()).results.map(m=>m.body);
    const original=[...new Set([row.body,...texts])].filter(Boolean).join('\n').slice(0,8000);
    const fields={address:'Adresse|Anschrift',object:'Objekt|Fahrzeug',desiredDate:'Wunschtermin|Termin',services:'Leistung(?:en)?|Service'};
    const extracted=Object.fromEntries(Object.entries(fields).map(([key,label])=>[key,new RegExp('(?:^|\\n)(?:'+label+')\\s*:\\s*([^\\n]{1,250})','iu').exec(original)?.[1]?.trim()??null]));
    if(!extracted.desiredDate)extracted.desiredDate=/\b(?:20\d{2}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.20\d{2})\b/u.exec(original)?.[0]??null;
    if(!extracted.address)extracted.address=/\b[\p{Lu}][\p{L}.-]*(?:straße|strasse|weg|platz|allee)\s+\d+[a-z]?\b/iu.exec(original)?.[0]??null;
    return {...extracted,name:row.name??'',email:row.email??'',phone:row.phone??''};

  }),
  skill('draft_reply_message','write',{channel:choice('email','whatsapp'),messageId:id,body:string(1400)},async(env,p,scope)=>{
    const {preferences}=await import('./index.mjs');
    const config=await preferences(env,scope),{signature}=await communicationPreferences(env);
    let reply=p.body;
    if(!reply){
      let messages;
      if(p.channel==='email'){
        const source=await env.DB.prepare("SELECT m.* FROM mail_messages m WHERE m.id=? AND m.synthetic=? AND m.direction='INBOUND' AND m.folder NOT IN ('Trash','Spam') AND "+permitsMailSort).bind(p.messageId,Number(scope)).first();
        need(source,'E-Mail für diese Automatik nicht verfügbar.',404);
        const history=await threadMessages(env,source,Number(scope));
        messages=(history.length?history:[source]).map(row=>({from:row.direction==='INBOUND'?'customer':'owner',text:row.text_body,at:row.received_at}));
      }else{
        const source=await env.DB.prepare("SELECT conversation_key FROM whatsapp_messages WHERE id=? AND synthetic=? AND inbox_incoming=1").bind(p.messageId,Number(scope)).first();
        need(source,'Chat nicht verfügbar.',404);
        const {suggestWhatsAppReply}=await import('../../whatsapp.mjs');
        const result=await suggestWhatsAppReply(env,{conversationKey:source.conversation_key,confirmed:true,style:{freundlich:'friendly',knapp:'short',sachlich:'professional'}[config.tone],draft:'Anrede: '+config.salutation},scope);
        reply=result.text;
      }
      if(messages){
        const {suggestConversationReply}=await import('../../compose-ai.mjs');
        const result=await suggestConversationReply(env,{channel:'email',style:{freundlich:'friendly',knapp:'short',sachlich:'professional'}[config.tone],messages,draft:'Anrede: '+config.salutation},scope);
        reply=result.text;
      }
    }
    const label=p.channel==='email'?'E-Mail':'WhatsApp';
    const draft=await previewDraftAction(env,label+'-Antwortentwurf '+p.messageId+': '+reply.replace(/\s+/g,' '),scope);
    need(draft,'Antworttext oder Nachricht prüfen.');
    const body=[reply,p.channel==='email'?signature:''].filter(Boolean).join('\n\n');
    need(body.length<=1600,'Antwort mit Signatur ist zu lang.');
    return {...draft,input:{...draft.input,body},details:[...draft.details.slice(0,-1),body]};
  },['channel','messageId']),
  skill('prepare_quote_follow_ups','read',{days:integer(1,365)},async(env,p,scope)=>{
    const {preferences}=await import('./index.mjs');
    const [orders,style,voice]=await Promise.all([agingOrders(env,scope,p.days,true),communicationPreferences(env),preferences(env,scope)]);
    return {drafts:orders.map(o=>({orderId:o.id,recipient:o.email,text:'Hallo '+(o.name||'')+',\n\ngibt es noch Fragen '+(voice.salutation==='Du'?'zu deinem':'zu Ihrem')+' Angebot '+o.wg+'?\n\n'+style.signature}))};
  })
];
