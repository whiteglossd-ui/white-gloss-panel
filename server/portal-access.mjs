import {randomBytes} from 'node:crypto';
import {need} from '../src/domain.mjs';
import {assertRecordOperation} from '../src/record-compat.mjs';
import {getOrder} from '../src/worker.mjs';
import {eligible} from './customer-auth.mjs';
import {digest,sessionCookie} from './auth.mjs';
import {KONFIGURATOR} from './public-booking.mjs';

export async function issuePortalLink(env,order){
  assertRecordOperation(order,'send');
  const email=String(order.source.email??'').trim().toLowerCase();
  need(!order.synthetic&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&digest(email)!==env.OWNER_EMAIL_SHA256,'Persönliche Kundenadresse erforderlich.',409);
  const token=randomBytes(32).toString('hex'),expires=Date.now()+86400000;
  await env.DB.prepare('INSERT INTO portal_links(hash,order_id,email,expires) VALUES(?,?,?,?)').bind(digest(token),order.id,email,expires).run();
  return {url:new URL('/portal/'+token,env.PANEL_ORIGIN).href,expires};
}

export function inviteCustomer(env,id,expectedEmail){
  const row=env.DB.sql.prepare('SELECT data FROM customers WHERE id=? AND synthetic=0').get(id);
  const customer=row&&JSON.parse(row.data),email=String(customer?.email??'').trim().toLowerCase();
  need(customer&&email===expectedEmail&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&eligible(env,email),'Kundenadresse oder Zugangsberechtigung wurde geändert.',409);
  return customer;
}

async function openCustomerInvite(env,link,now,request){
  inviteCustomer(env,link.customer_id,link.email);
  const raw=randomBytes(32).toString('hex'),session=digest(raw);
  const [created]=await env.DB.batch([
    env.DB.prepare(`INSERT INTO auth_sessions SELECT ?,i.email,?,? FROM customer_portal_invites i JOIN customers c ON c.id=i.customer_id
      WHERE i.hash=? AND i.opened IS NULL AND i.expires>? AND i.state IN ('pending','sent','unknown') AND c.synthetic=0 AND lower(trim(json_extract(c.data,'$.email')))=i.email`).bind(session,now+86400000,now,link.hash,now),
    env.DB.prepare('UPDATE customer_portal_invites SET opened=? WHERE hash=? AND EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(now,link.hash,session),
    env.DB.prepare('INSERT INTO auth_customer_sessions SELECT ?,revision FROM auth_customer_credentials WHERE email=? AND EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(session,link.email,session)
  ]);
  need(created.meta.changes===1,'Der Portal-Link ist abgelaufen oder bereits verwendet.',410);
  return sessionCookie(new Response(null,{status:303,headers:{Location:'/kunde','Cache-Control':'no-store'}}),raw,false,request);
}

export async function openPortalLink(env,request){
  const token=new URL(request.url).pathname.slice('/portal/'.length);
  need(/^[a-f0-9]{64}$/.test(token),'Ungültiger Portal-Link.',404);
  if(request.method==='HEAD')return new Response(null,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
  if(request.method==='GET'){
    // Mail scanners may prefetch this page. Only the customer's explicit POST consumes the link.
    return new Response('<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kundenzugang</title><link rel="stylesheet" href="/kunde.css"><main class="portal-card"><h1>Dein persönlicher Zugang</h1><form method="post"><button class="primary">Kundenportal öffnen</button></form></main></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
  }
  need(request.method==='POST'&&request.headers.get('origin')===env.PANEL_ORIGIN,'Ungültiger Ursprung.',403);
  const hash=digest(token),now=Date.now();
  const link=await env.DB.prepare('SELECT * FROM portal_links WHERE hash=? AND opened IS NULL AND expires>?').bind(hash,now).first();
  if(!link){
    const customerLink=await env.DB.prepare('SELECT * FROM customer_portal_invites WHERE hash=? AND opened IS NULL AND expires>?').bind(hash,now).first();
    if(customerLink)return openCustomerInvite(env,customerLink,now,request);
  }
  need(link,'Der Portal-Link ist abgelaufen oder bereits verwendet.',410);
  const order=await getOrder(env,link.order_id);
  assertRecordOperation(order,'customer-document');
  need(!order.synthetic&&!order.trash?.deletedAt&&String(order.source.email).trim().toLowerCase()===link.email&&digest(link.email)!==env.OWNER_EMAIL_SHA256,'Portal-Link nicht mehr gültig.',410);
  const raw=randomBytes(32).toString('hex'),session=digest(raw);
  const [created]=await env.DB.batch([
    env.DB.prepare(`INSERT INTO auth_sessions SELECT ?,email,?,? FROM portal_links WHERE hash=? AND opened IS NULL AND expires>?
      AND EXISTS(SELECT 1 FROM orders WHERE id=? AND version=? AND synthetic=0)`).bind(session,now+86400000,now,hash,now,order.id,order.version),
    env.DB.prepare('UPDATE portal_links SET opened=? WHERE hash=? AND EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(now,hash,session),
    env.DB.prepare('INSERT INTO auth_customer_sessions SELECT ?,revision FROM auth_customer_credentials WHERE email=? AND EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(session,link.email,session)
  ]);
  need(created.meta.changes===1,'Portal-Link nicht mehr gültig.',410);
  return sessionCookie(new Response(null,{status:303,headers:{Location:new URL(request.url).searchParams.get('ziel')==='folgetermin'?KONFIGURATOR:'/kunde#'+order.id,'Cache-Control':'no-store'}}),raw,false,request);
}
