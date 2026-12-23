import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {getOrder,protect,setting} from '../src/worker.mjs';
import {providerOperations} from '../server/providers.mjs';

test('Angebotsnachfrage braucht Versandfreigabe, ersten Versand und ausdrückliche Betreiberaktion',async t=>{
  const env={PANEL_ORIGIN:'https://panel.example.invalid',OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:randomBytes(32).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());await createApplication(env);
  const id=randomUUID(),token=randomBytes(32).toString('hex'),data={id,wg:'WG-000001',status:'Angebot offen',synthetic:false,source:{name:'Max Muster',email:'max@example.invalid'},offerToken:token,offer:{expiresAt:'2030-11-30T10:00:00Z',totalCents:14900},payments:[],notes:[]};
  await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,data.wg,data.status,JSON.stringify(data),new Date().toISOString(),'test','fixture').run();
  const order=await getOrder(env,id),send=()=>providerOperations.action(env,order,'offerFollowUp',{});
  await assert.rejects(send,/freigeben/);
  await setting(env,'resendKey',await protect(env,randomBytes(32).toString('base64url')));await setting(env,'emailVerified',true);await setting(env,'sendApproved',true);await setting(env,'sender','White Gloss <sender@example.invalid>');
  await assert.rejects(send,/noch nicht per E-Mail/);
  const at=new Date().toISOString();await env.DB.prepare("INSERT INTO jobs(id,order_id,kind,state,created_at,updated_at) VALUES(?,?,?,'sent',?,?)").bind(randomUUID(),id,'offer-'+digest(token),at,at).run();
  const oldFetch=globalThis.fetch;let calls=0,payload;
  globalThis.fetch=async(_url,options)=>{calls++;payload=JSON.parse(options.body);return Response.json({id:'synthetic-provider-id'});};
  t.after(()=>{globalThis.fetch=oldFetch;});
  await send();await assert.rejects(send,/bereits nachgefasst/);assert.equal(calls,1);
  assert.match(payload.subject,/Nachfrage zu deinem/);assert.match(payload.text,/\/kunde\b/);assert.doesNotMatch(payload.text,new RegExp(token));
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM jobs WHERE order_id=? AND kind LIKE 'offer-followup-%'").bind(id).first()).n,1);
});
