import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {handleMcp} from '../server/mcp.mjs';
import {setCustomerDataAllowed} from '../server/mcp-rechte.mjs';
import {origin,redirect,verifier,challenge} from './mcp-fixture.mjs';

// Zweite Verbindung (Copilot/Open WebUI): nur panel:read, Kundendaten in Grundstellung gesperrt.
// Alle Angaben erfunden, keine Kundendaten.
const copilotRedirect='https://copilot.example/oauth/clients/mcp:panel/callback';
const hash=s=>createHash('sha256').update(s).digest('hex');
function setup(t){
  const env={PANEL_ORIGIN:origin,PANEL_MCP_ENABLED:'true',PANEL_MCP_CLIENT_ID:'test-client',PANEL_MCP_REDIRECT_URI:redirect,
    PANEL_MCP_CLIENT_ID_2:'copilot-client',PANEL_MCP_REDIRECT_URI_2:copilotRedirect,PANEL_MCP_CLIENT_NAME_2:'Copilot',
    OWNER_EMAIL_SHA256:hash('owner@example.test'),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),
    datenkernStatus:{state:'an'},DB:new PanelDatabase(':memory:')};
  t.after(()=>env.DB.close());
  const call=(path,body=null,headers={})=>handleMcp(env,new Request(origin+path,{method:body===null?'GET':'POST',headers:body===null?headers:{'content-type':'application/x-www-form-urlencoded',...headers},...(body===null?{}:{body:typeof body==='string'?body:new URLSearchParams(body).toString()})}),async request=>request.headers.get('cookie')==='owner'?'owner@example.test':null);
  const params={response_type:'code',client_id:'copilot-client',redirect_uri:copilotRedirect,scope:'panel:read',state:'state-value',resource:origin+'/mcp',code_challenge:challenge,code_challenge_method:'S256'};
  const consent=async(extra={})=>{
    const r=await call('/auth/mcp/authorize?'+new URLSearchParams({...params,...extra}),null,{cookie:'owner'});
    return {status:r.status,html:await r.text()};
  };
  const grant=async()=>{
    const {html}=await consent();
    const token=html.match(/name="consent" value="([^"]+)"/)?.[1];assert.ok(token);
    const r=await call('/auth/mcp/authorize',{consent:token,decision:'allow'},{cookie:'owner',origin});
    assert.equal(r.status,303);
    const url=new URL(r.headers.get('location'));
    assert.equal(url.origin+url.pathname,copilotRedirect);
    return url.searchParams.get('code');
  };
  // Kein resource am Token-Endpunkt: manche Clients lassen es weg, der Code bleibt trotzdem gebunden.
  const exchange=(code,clientId='copilot-client',redirectUri=copilotRedirect)=>call('/auth/mcp/token',{grant_type:'authorization_code',client_id:clientId,redirect_uri:redirectUri,code,code_verifier:verifier});
  const rpc=(access,method,params2={})=>call('/mcp',JSON.stringify({jsonrpc:'2.0',id:1,method,params:params2}),{'content-type':'application/json',accept:'application/json, text/event-stream',authorization:'Bearer '+access});
  return {env,call,params,consent,grant,exchange,rpc};
}
test('Copilot-Verbindung: Freigabeseite nennt Copilot und bietet keine Entwürfe an',async t=>{
  const f=setup(t),{status,html}=await f.consent();
  assert.equal(status,200);
  assert.match(html,/mit Copilot verbinden/);
  assert.doesNotMatch(html,/allow_draft/);
  assert.match(html,/Finanzdaten bleiben für diese Verbindung immer gesperrt/);
  // Entwurfs-Scope ist für diese Verbindung nicht zu haben, auch wenn der Datenkern an ist.
  assert.equal((await f.consent({scope:'panel:datenkern.entwurf'})).status,400);
  assert.equal((await f.consent({client_id:'fremd'})).status,400);
  assert.equal((await f.consent({redirect_uri:redirect})).status,400);
});
test('Copilot liest nur Neutrales und Webseite; Kundendaten bleiben gesperrt',async t=>{
  const f=setup(t),code=await f.grant();
  // Code der Copilot-Verbindung lässt sich nicht über die ChatGPT-Verbindung einlösen.
  assert.equal((await f.exchange(code,'test-client',redirect)).status,400);
  const token=await (await f.exchange(code)).json();
  assert.ok(token.access_token);
  const list=await (await f.rpc(token.access_token,'tools/list')).json();
  const names=list.result.tools.map(tool=>tool.name);
  for(const name of ['panel_profile','panel_connections','datenkern_vorschau','datenkern_eintraege','datenkern_text_pruefen'])assert.ok(names.includes(name),name);
  for(const name of ['panel_customers','panel_orders','panel_messages','panel_invoices','datenkern_entwurf_anlegen','datenkern_entwurf_aendern'])assert.ok(!names.includes(name),name);
  const blocked=await (await f.rpc(token.access_token,'tools/call',{name:'panel_customers',arguments:{}})).json();
  assert.equal(blocked.result.isError,true);
  assert.match(blocked.result.content[0].text,/Kundendaten sind für diese KI-Verbindung gesperrt/);
  // Globale Kundendaten-Freigabe (für die erste Verbindung) darf den Copilot nie entsperren.
  await setCustomerDataAllowed(f.env,true);
  const listAfter=await (await f.rpc(token.access_token,'tools/list')).json();
  const namesAfter=listAfter.result.tools.map(tool=>tool.name);
  for(const name of ['panel_customers','panel_orders','panel_messages','panel_invoices','panel_dashboard','panel_bookings','panel_vehicles','panel_appointments','panel_documents','panel_media','panel_open_items','panel_dunning','panel_receipt_inbox','panel_accounting','panel_email_deliveries','panel_email_delivery_check'])assert.ok(!namesAfter.includes(name),name);
  for(const name of ['panel_customers','panel_orders','panel_messages','panel_invoices']){
    const call=await (await f.rpc(token.access_token,'tools/call',{name,arguments:{}})).json();
    assert.equal(call.result.isError,true,name);
    assert.match(call.result.content[0].text,/Kundendaten sind für diese KI-Verbindung gesperrt/,name);
  }
});
