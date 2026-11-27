import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {getOrder,protect,setting} from '../src/worker.mjs';
import {providerOperations} from '../server/providers.mjs';

test('neuer Terminvorschlag nutzt nur freigegebenen Versand mit festem Wiederholungsschlüssel',async t=>{
  const env={PANEL_ORIGIN:'https://panel.example.invalid',OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:randomBytes(32).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());await createApplication(env);
  const id=randomUUID(),wg='WG-000001',data={id,wg,status:'Angenommen',synthetic:false,source:{name:'Max Muster',email:'max@example.invalid',vehicle:'VW Golf'},acceptance:{at:'2026-11-01T10:00:00Z'},appointment:{start:'2030-11-28T09:00:00Z',end:'2030-11-28T12:00:00Z',duration:180,delivery:'Kunde bringt',location:'Horb'},payments:[],notes:[]};
  await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,wg,data.status,JSON.stringify(data),new Date().toISOString(),'test','fixture').run();
  const order=await getOrder(env,id);let calls=0,payload;
  const oldFetch=globalThis.fetch;globalThis.fetch=async(_url,options)=>{calls++;payload=JSON.parse(options.body);return Response.json({id:'synthetic-provider-id'});};
  t.after(()=>{globalThis.fetch=oldFetch;});
  await providerOperations.proposalMail(env,order);assert.equal(calls,0);
  await setting(env,'resendKey',await protect(env,randomBytes(32).toString('base64url')));
  await setting(env,'emailVerified',true);await setting(env,'sendApproved',true);await setting(env,'sender','White Gloss <sender@example.invalid>');
  await providerOperations.proposalMail(env,order);await providerOperations.proposalMail(env,order);
  assert.equal(calls,1);assert.match(payload.subject,/Neuer Terminvorschlag/);
  assert.match(payload.text,/unverbindlich/);assert.match(payload.text,/\/kunde\b/);assert.doesNotMatch(payload.text,/\/kunde#|token=/i);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM jobs WHERE order_id=? AND kind LIKE 'appointment-proposal-%'").bind(id).first()).n,1);
});
