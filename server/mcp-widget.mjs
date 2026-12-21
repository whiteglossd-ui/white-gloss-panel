import {berlinISO,nextStep} from '../src/domain.mjs';
import {visible,customerVisible} from './mcp-visibility.mjs';
import {reviewPolicy} from './whatsapp.mjs';
import {readWidgetNews} from './widget-news.mjs';

const str=(value,max)=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,max):'';
const rows=async(env,sql,values=[])=>((await env.DB.prepare(sql).bind(...values).all()).results??[]);
const berlinDay=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(now);
const addDays=(day,count)=>{const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+count);return date.toISOString().slice(0,10);};
const CLOSED="('Bezahlt','Abgelehnt','Storniert','Abgelaufen')";
const APPOINTMENT_LIMIT=60,ORDER_LIMIT=20,INBOX_LIMIT=8;
// Mail and WhatsApp rows may exist without an order. A contact whose record is
// restricted, or a thread linked to a hidden order, still stays out.
const contactVisible=(key,value)=>`NOT EXISTS(SELECT 1 FROM customers c WHERE c.synthetic=0 AND json_extract(c.data,'$.${key}')=${value} AND NOT (${customerVisible}))`;
const MAIL_FROM=`FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id
  WHERE m.synthetic=0 AND m.direction='INBOUND' AND s.read_at IS NULL AND COALESCE(s.work_folder,m.folder)='INBOX'
  AND ${contactVisible('emailKey','lower(m.from_address)')}
  AND NOT EXISTS(SELECT 1 FROM mail_order_links l JOIN orders o ON o.id=l.order_id WHERE l.message_id=m.id AND NOT (${visible}))`;
const WHATSAPP_WHERE=`u.synthetic=0 AND ${contactVisible('phoneKey','u.conversation_key')}
  AND NOT EXISTS(SELECT 1 FROM whatsapp_suggestions g JOIN whatsapp_decisions d ON d.suggestion_id=g.id JOIN orders o ON o.id=d.order_id
    WHERE g.conversation_key=u.conversation_key AND g.synthetic=0 AND NOT (${visible}))`;

function summary(row){
  const order={...JSON.parse(row.data),id:row.id,status:row.status};
  return {order,view:{id:row.id,wg:row.wg,customer:str(order.source?.name,80),vehicle:str(order.source?.vehicle,80),status:row.status}};
}
async function appointments(env,today){
  // From the first of the month, so the widget can mark past days in its calendar.
  const from=today.slice(0,8)+'01',until=addDays(today,45);
  const found=await rows(env,`SELECT o.id,o.wg,o.status,o.data FROM orders o WHERE ${visible}
    AND json_type(o.data,'$.appointment.confirmation')='object' AND o.status NOT IN ('Storniert','Abgelehnt','Abgelaufen')
    AND julianday(json_extract(o.data,'$.appointment.start'))<julianday(?) AND julianday(json_extract(o.data,'$.appointment.end'))>julianday(?)
    ORDER BY julianday(json_extract(o.data,'$.appointment.end'))<=julianday(?),julianday(json_extract(o.data,'$.appointment.start')),o.id LIMIT ?`,
    [berlinISO(until+'T00:00'),berlinISO(from+'T00:00'),berlinISO(today+'T00:00'),APPOINTMENT_LIMIT+1]);
  const items=found.slice(0,APPOINTMENT_LIMIT).map(row=>{const {order,view}=summary(row);return {...view,start:str(order.appointment.start,50),end:str(order.appointment.end,50)};});
  return {from,until,hasMore:found.length>APPOINTMENT_LIMIT,items:items.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))};
}
async function orders(env){
  const counts=await rows(env,`SELECT o.status,COUNT(*) count FROM orders o WHERE ${visible} AND o.status NOT IN ${CLOSED} GROUP BY o.status ORDER BY o.status`);
  const found=await rows(env,`SELECT o.id,o.wg,o.status,o.data,o.updated_at FROM orders o WHERE ${visible} AND o.status NOT IN ${CLOSED} ORDER BY o.updated_at DESC,o.id LIMIT ?`,[ORDER_LIMIT]);
  return {open:counts.reduce((sum,row)=>sum+row.count,0),counts,items:found.map(row=>{const {order,view}=summary(row);return {...view,nextStep:nextStep(order),updatedAt:row.updated_at};})};
}
async function mail(env){
  const count=await rows(env,`SELECT COUNT(*) n ${MAIL_FROM}`);
  const found=await rows(env,`SELECT m.id,m.from_name,m.from_address,m.subject,m.received_at ${MAIL_FROM} ORDER BY m.received_at DESC,m.id LIMIT ?`,[INBOX_LIMIT]);
  return {unread:count[0].n,items:found.map(row=>({id:row.id,from:str(row.from_name,80)||str(row.from_address,80),subject:str(row.subject,140),receivedAt:row.received_at}))};
}
async function whatsapp(env){
  if(reviewPolicy(env))return {unread:0,items:[]};
  const count=await rows(env,`SELECT COUNT(*) n FROM whatsapp_unread u WHERE ${WHATSAPP_WHERE}`);
  const found=await rows(env,`WITH open AS (SELECT u.conversation_key,COUNT(*) unread,MAX(m.rowid) latest FROM whatsapp_unread u JOIN whatsapp_messages m ON m.id=u.message_id WHERE ${WHATSAPP_WHERE} GROUP BY u.conversation_key)
    SELECT m.id,m.profile_name,m.message_type,substr(m.body,1,300) body,m.received_at,open.unread FROM open JOIN whatsapp_messages m ON m.rowid=open.latest ORDER BY m.received_at DESC,m.id LIMIT ?`,[INBOX_LIMIT]);
  return {unread:count[0].n,items:found.map(row=>({id:row.id,name:str(row.profile_name,80),unread:row.unread,type:row.message_type,preview:str(row.body,140),receivedAt:row.received_at}))};
}
export async function readWidget(env,now=Date.now()){
  const today=berlinDay(now);
  return {today,timezone:'Europe/Berlin',retrievedAt:new Date(now).toISOString(),source:'White-Gloss Panel',mode:'read-only',untrustedContent:true,
    appointments:await appointments(env,today),orders:await orders(env),mail:await mail(env),whatsapp:await whatsapp(env),news:await readWidgetNews(env,now)};
}
