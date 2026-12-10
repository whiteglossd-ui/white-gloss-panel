import {need} from '../../../src/domain.mjs';
import {group,id,string,choice,integer,agingOrders} from './shared.mjs';
import {communicationPreferences} from '../../communication-preferences.mjs';
import {previewDraftAction} from '../../ai/draft-actions.mjs';
import {listMessages,listQuery} from '../../mailbox-center.mjs';
import {readCustomerRecord} from '../../customer-record.mjs';
const skill=group('communications');
export const communications=[
  skill('get_unread_action_inbox','read',{},async(env,_input,scope)=>{
    const query=listQuery(new URLSearchParams({smart:'action',folder:'INBOX',limit:'12'}));
    const {total,messages}=await listMessages(env,Number(scope),query);
    return {total,messages:messages.map(m=>({id:m.id,subject:m.subject,sender:m.from_name}))};
  }),
  skill('summarize_customer_history','read',{customerId:id},async(env,{customerId},scope)=>{
    const allowed=await env.DB.prepare("SELECT id FROM customers WHERE id=? AND synthetic=? AND COALESCE(json_extract(data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')").bind(customerId,Number(scope)).first();
    need(allowed,'Kundenakte nicht verfügbar.',404);
    const {record}=await readCustomerRecord(env,customerId);
    return {orders:record.orders,messages:record.messages.slice(0,12)};
  }),
  skill('extract_booking_data_from_thread','read',{channel:choice('email','whatsapp'),messageId:id},async(env,p,scope)=>{
    const sql=p.channel==='email'?"SELECT text_body body FROM mail_messages WHERE id=? AND synthetic=? AND direction='INBOUND' AND folder NOT IN ('Spam','Trash')":"SELECT body FROM whatsapp_messages WHERE id=? AND synthetic=? AND inbox_incoming=1";
    const row=await env.DB.prepare(sql).bind(p.messageId,Number(scope)).first();
    need(row,'Nachricht nicht verfügbar.',404);
    const fields={address:'Adresse|Anschrift',object:'Objekt|Fahrzeug',desiredDate:'Wunschtermin|Termin',services:'Leistungen?|Service'};
    return Object.fromEntries(Object.entries(fields).map(([key,label])=>[key,new RegExp('(?:^|\\n)(?:'+label+')\\s*:\\s*([^\\n]{1,250})','iu').exec(row.body)?.[1]?.trim()??null]));
  }),
  skill('draft_reply_message','write',{channel:choice('email','whatsapp'),messageId:id,body:string(1400)},async(env,p,scope)=>{
    const {signature}=await communicationPreferences(env);
    const command=(p.channel==='email'?'E-Mail':'WhatsApp')+'-Antwortentwurf '+p.messageId+': '+p.body;
    const draft=await previewDraftAction(env,command,scope);
    need(draft,'Antworttext oder Nachricht prüfen.');
    const body=[p.body,signature].filter(Boolean).join('\n\n');
    need(body.length<=1600,'Antwort mit Signatur ist zu lang.');
    return {...draft,input:{...draft.input,body},details:[...draft.details.filter(v=>v!==p.body),body]};
  }),
  skill('prepare_quote_follow_ups','read',{days:integer(1,365)},async(env,p,scope)=>{
    const [orders,style]=await Promise.all([agingOrders(env,scope,p.days,true),communicationPreferences(env)]);
    return {drafts:orders.map(o=>({orderId:o.id,recipient:o.email,text:'Hallo '+(o.name||'')+',\n\ngibt es noch Fragen '+(style.salutation==='du'?'zu deinem':'zu Ihrem')+' Angebot '+o.wg+'?\n\n'+style.signature}))};
  })
];
