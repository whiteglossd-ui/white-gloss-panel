import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

test('Agenten-Zuordnungsentwurf bleibt bis zur Betreiberbestätigung unverbindlich und unveränderlich',async t=>{
  const origin='https://panel.example.invalid',secret=randomBytes(32).toString('base64url'),readSecret=randomBytes(32).toString('base64url');
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:randomBytes(32).toString('base64'),PANEL_AGENT_ENABLED:'true',PANEL_AGENT_DRAFT_ENABLED:'true',PANEL_AGENT_DRAFT_TOKEN_SHA256:digest(secret),PANEL_AGENT_READ_TOKEN_SHA256:digest(readSecret),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());const app=await createApplication(env);
  const id=randomUUID(),at=new Date().toISOString();
  await env.DB.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').bind(id,0,'synthetisch.pdf','application/pdf',digest('synthetisch'),10,at,'PANEL').run();
  const finance=await app.fetch(new Request(origin+'/api/agent-bridge/finance',{headers:{Authorization:'Bearer '+readSecret}}));
  assert.equal(finance.status,200);assert.deepEqual(Object.keys(await finance.json()),['mode','invoices','openItems','dunning','receipts']);
  assert.equal((await app.fetch(new Request(origin+'/api/agent-bridge/finance',{headers:{Authorization:'Bearer '+secret}}))).status,401);
  const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),'owner@example.invalid',Date.now()+3600000,Date.now()).run();
  const data={requestId:randomUUID(),documentId:id,version:0,category:'CLEANING_SUPPLIES',paymentPath:'QONTO_CARD',amountMinor:1200,documentDate:'2026-11-27',partner:'Musterhandel',note:'Prüfen'};
  const bridge=()=>app.fetch(new Request(origin+'/api/agent-draft-bridge',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(data)}));
  assert.equal((await bridge()).status,200);assert.equal((await bridge()).status,200);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM agent_assignment_drafts').first()).n,1);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM accounting_classifications').first()).n,0);
  const decide=()=>app.fetch(new Request(origin+'/api/agent/drafts/decision',{method:'POST',headers:{cookie:'__Host-wg-session='+raw,origin,'Content-Type':'application/json'},body:JSON.stringify({id:data.requestId,decision:'accept'})}));
  assert.equal((await decide()).status,200);assert.equal((await decide()).status,409);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM accounting_classifications').first()).n,1);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM accounting_events WHERE action IN ('AGENT_DRAFT_CREATED','AGENT_DRAFT_ACCEPTED')").first()).n,2);
  await assert.rejects(()=>env.DB.prepare('DELETE FROM agent_assignment_drafts WHERE id=?').bind(data.requestId).run(),/nicht gelöscht/);
  const unauthenticated=await app.fetch(new Request(origin+'/api/agent/drafts'));assert.equal(unauthenticated.status,401);
});
