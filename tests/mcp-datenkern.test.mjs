// KI-Zugang über /mcp (Lars' Auftrag 23.12.2026, Punkt 4): nur lesen und Entwürfe. Veröffentlichen, Löschen, Papierkorb und
// Kundendaten sind technisch gesperrt. Jeder Test läuft über die echte Anmeldung (OAuth) und den echten Endpunkt.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,origin,redirect,verifier} from './mcp-fixture.mjs';
import {SCHEMA} from '../src/schema.mjs';
import {startDatenkern} from '../server/datenkern-schalter.mjs';
import {DATENKERN_MCP_SCOPE,DATENKERN_ACTIONS} from '../server/datenkern-rechte.mjs';
import {MCP_TOOLS} from '../server/mcp-tools.mjs';
import {MCP_DRAFT_SCOPE,MCP_READ_SCOPE,setCustomerDataAllowed} from '../server/mcp-rechte.mjs';
import {handleMcpZugang,MCP_ZUGANG_PATH} from '../server/mcp-zugang.mjs';

const BOTH=MCP_READ_SCOPE+' '+MCP_DRAFT_SCOPE;
const PRIVATE='kunde.geheim@example.invalid';
async function setup(t,{datenkern=true}={}){
  const f=await fixture(t,{customerData:false});
  await f.env.DB.batch(SCHEMA.map(sql=>f.env.DB.prepare(sql)));
  if(datenkern){f.env.datenkernStatus=await startDatenkern(f.env);assert.equal(f.env.datenkernStatus.state,'an');}
  const data={source:{name:'Geheime Person',email:PRIVATE,phone:'0000'},status:'Preise prüfen'};
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind('o1','WG-000001','Preise prüfen',JSON.stringify(data),'2026-11-08T12:00:00Z','test','seed').run();
  const connect=async(scope,decision)=>{
    const page=await f.call('/auth/mcp/authorize?'+new URLSearchParams({...f.params,scope}),null,{cookie:'owner'});assert.equal(page.status,200);
    const html=await page.text(),consent=/name="consent" value="([^"]+)"/.exec(html)[1];
    const answer=await f.call('/auth/mcp/authorize',{consent,decision},{cookie:'owner',origin});
    if(answer.status!==303)return {html,answer};
    const code=new URL(answer.headers.get('location')).searchParams.get('code');
    const issued=await f.exchange(code),token=await issued.json();
    const rpc=async(method,params={})=>(await f.call('/mcp',JSON.stringify({jsonrpc:'2.0',id:1,method,params}),{'content-type':'application/json',accept:'application/json, text/event-stream',authorization:'Bearer '+token.access_token})).json();
    return {html,answer,token,rpc,tools:async()=>(await rpc('tools/list')).result.tools.map(tool=>tool.name),call:(name,args={})=>rpc('tools/call',{name,arguments:args})};
  };
  return {...f,connect};
}
const faq=(id,values={})=>({id,question:'Wie läuft die Annahme ab?',answer:'Du bringst dein Auto vorbei. Wir schauen es gemeinsam an.',shown_on:[],...values});
const dkState=db=>JSON.stringify(db.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'dk_%' ORDER BY name").all().map(({name})=>[name,db.sql.prepare(`SELECT * FROM ${name}`).all()]));

test('M1 Entwurf-Verbindung: liest die Webseite, legt Entwürfe an, sieht keine Kundendaten',async t=>{
  const f=await setup(t),ki=await f.connect(BOTH,'allow_draft');
  assert.equal(MCP_DRAFT_SCOPE,DATENKERN_MCP_SCOPE,'ein Name für den Scope');
  assert.equal(ki.token.scope,MCP_DRAFT_SCOPE,'nie gemischt mit panel:read');
  assert.match(ki.html,/Kundendaten sind für diese Verbindung immer gesperrt/);
  assert.deepEqual(await ki.tools(),['panel_profile','panel_connections','datenkern_vorschau','datenkern_eintraege','datenkern_text_pruefen','datenkern_entwurf_anlegen','datenkern_entwurf_aendern']);
  const created=await ki.call('datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('annahme')});
  assert.deepEqual(created.result.structuredContent,{tabelle:'dk_faq',kennung:'annahme',version:1,status:'entwurf'});
  const one=await ki.call('datenkern_eintraege',{tabelle:'dk_faq',kennung:'annahme'});
  assert.deepEqual(one.result.structuredContent.eintraege.map(row=>[row.id,row.status]),[['annahme','entwurf']]);
  assert.equal(f.env.DB.sql.prepare('SELECT COUNT(*) n FROM dk_releases').get().n,0,'nichts veröffentlicht');
  assert.equal(f.env.DB.sql.prepare("SELECT actor_kind k FROM dk_change_log WHERE entity_id='annahme'").get().k,'ki');
});

test('M2 Negativ: jedes Kundendaten-Werkzeug ist für die Entwurf-Verbindung gesperrt, auch mit Freigabe',async t=>{
  const f=await setup(t),ki=await f.connect(MCP_DRAFT_SCOPE,'allow_draft');
  await setCustomerDataAllowed(f.env,true);
  const samples={panel_media:{wg:'WG-000001'},panel_email_delivery_check:{jobId:'x'},panel_dot_order_handoff:{token:'a'.repeat(32)},panel_dot_handoff_pilot:{token:'a'.repeat(32)}};
  for(const {name} of MCP_TOOLS){
    if(['panel_profile','panel_connections'].includes(name))continue;
    const raw=JSON.stringify(await ki.call(name,samples[name]??{}));
    assert.match(raw,/Kundendaten sind für diese KI-Verbindung gesperrt/,name);
    assert.ok(!raw.includes(PRIVATE)&&!raw.includes('Geheime Person'),name);
  }
  for(const name of ['panel_profile','panel_connections','datenkern_vorschau'])assert.ok(!JSON.stringify(await ki.call(name)).includes(PRIVATE),name);
});

test('M3 Lese-Verbindung: Kundendaten erst nach Lars’ Freigabe, Sperren wirkt sofort, Schreiben nie',async t=>{
  const f=await setup(t),ki=await f.connect(BOTH,'allow');
  assert.equal(ki.token.scope,MCP_READ_SCOPE);
  assert.ok(!(await ki.tools()).includes('panel_customers'));
  for(const name of ['panel_orders','panel_customers','panel_messages','panel_invoices','panel_dashboard'])assert.match(JSON.stringify(await ki.call(name)),/gesperrt/,name);
  for(const q of ['','Geheime','dot-order:zzz','dot-order:'+'a'.repeat(31)])assert.match(JSON.stringify(await ki.call('panel_orders',{q})),/gesperrt/,q);
  assert.match(JSON.stringify(await ki.call('panel_orders',{q:'dot-order:'+'a'.repeat(32),limit:5})),/gesperrt/,'keine zusätzlichen Filter');
  await setCustomerDataAllowed(f.env,true);
  assert.ok(JSON.stringify(await ki.call('panel_orders')).includes(PRIVATE),'mit Freigabe lesbar');
  await setCustomerDataAllowed(f.env,false);
  assert.match(JSON.stringify(await ki.call('panel_orders')),/gesperrt/,'Sperre wirkt ohne neue Anmeldung');
  const before=dkState(f.env.DB);
  assert.ok(!(await ki.tools()).some(name=>name.startsWith('datenkern_entwurf')));
  const write=await ki.call('datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('x')});
  assert.match(write.result.content[0].text,/darf nur lesen/);
  assert.equal(dkState(f.env.DB),before);
});

test('M4 Negativ: Veröffentlichen, Löschen, Papierkorb, Rückgängig, Preise und Fotos gehen über /mcp nicht',async t=>{
  const f=await setup(t),ki=await f.connect(MCP_DRAFT_SCOPE,'allow_draft'),before=dkState(f.env.DB);
  const ownerOnly=Object.entries(DATENKERN_ACTIONS).filter(([,roles])=>!roles.includes('ki')).map(([action])=>action);
  for(const action of ['veroeffentlichen','rueckgaengig','papierkorb','wiederherstellen','zuruecksetzen','reihenfolge','bild_hochladen','freigaben','protokoll'])assert.ok(ownerOnly.includes(action),action);
  for(const name of [...ownerOnly.map(action=>'datenkern_'+action),'datenkern_loeschen','datenkern_publish','publish','delete','../datenkern_vorschau','__proto__','constructor']){
    const answer=await ki.call(name);assert.ok(answer.error||answer.result.isError,name);
  }
  const attempts=[['datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:{...faq('a'),status:'aktiv'}}],
    ['datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:{...faq('b'),deleted_at:'2026-12-23T00:00:00.000Z'}}],
    ['datenkern_entwurf_anlegen',{tabelle:'dk_releases',werte:{id:'x'}}],['datenkern_entwurf_anlegen',{tabelle:'orders',werte:{id:'x'}}],
    ['datenkern_entwurf_anlegen',{tabelle:'dk_media',werte:{id:'x'}}],
    ['datenkern_entwurf_anlegen',{tabelle:'dk_packages',werte:{id:'neu',label:'Neu',base_price_eur:1,lack_surcharge:false,listed_as_from:false}}],
    ['datenkern_entwurf_aendern',{tabelle:'dk_packages',kennung:'classic',version:1,aenderungen:{base_price_eur:1}}],
    ['datenkern_entwurf_aendern',{tabelle:'dk_opening_hours',kennung:'mo',version:1,aenderungen:{deleted_at:'2026-12-23T00:00:00.000Z'}}],
    ['datenkern_entwurf_aendern',{tabelle:'dk_opening_hours',kennung:'mo',version:1,aenderungen:{note:'KI'}}],
    ['datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('c'),rolle:'betreiber'}],
    ['datenkern_eintraege',{tabelle:'orders'}],['datenkern_eintraege',{tabelle:'dk_faq',kennung:"x' OR 1=1 --",sql:'1'}]];
  for(const [name,args] of attempts){const answer=await ki.call(name,args);assert.equal(answer.result?.isError,true,JSON.stringify(args));}
  assert.equal(dkState(f.env.DB),before,'nichts geschrieben');
});

test('M5 Anmeldung: kein Mehr an Rechten durch Anfrage, Tausch oder Erneuern; abgeschalteter Bereich bietet nichts an',async t=>{
  const f=await setup(t);
  for(const scope of ['panel:write',BOTH+' panel:write',MCP_READ_SCOPE+' '+MCP_READ_SCOPE,MCP_READ_SCOPE+'  '+MCP_DRAFT_SCOPE,'']){
    assert.equal((await f.call('/auth/mcp/authorize?'+new URLSearchParams({...f.params,scope}),null,{cookie:'owner'})).status,400,scope);
  }
  assert.equal((await f.connect(MCP_READ_SCOPE,'allow_draft')).answer.status,400,'Entwürfe nur, wenn angefragt');
  assert.equal((await f.connect(MCP_DRAFT_SCOPE,'allow')).answer.status,400);
  assert.equal((await f.call('/auth/mcp/authorize?'+new URLSearchParams({...f.params,scope:BOTH}),null,{cookie:'customer'})).status,403,'Kunden geben nichts frei');
  const read=await f.connect(MCP_READ_SCOPE,'allow');
  const refresh=scope=>f.call('/auth/mcp/token',{grant_type:'refresh_token',client_id:'test-client',redirect_uri:redirect,resource:origin+'/mcp',refresh_token:read.token.refresh_token,scope});
  assert.equal((await refresh(MCP_DRAFT_SCOPE)).status,400,'Erneuern macht aus Lesen kein Schreiben');
  const renewed=await (await refresh(MCP_READ_SCOPE)).json();assert.equal(renewed.scope,MCP_READ_SCOPE);
  assert.ok(verifier);
  const draft=await f.connect(MCP_DRAFT_SCOPE,'allow_draft');
  f.env.PANEL_DATENKERN_ENABLED='false';
  assert.deepEqual(await draft.tools(),['panel_profile','panel_connections'],'Notschalter nimmt alle Webseiten-Werkzeuge weg');
  assert.ok((await draft.call('datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('aus')})).error);
  assert.deepEqual((await (await f.call('/.well-known/oauth-protected-resource/mcp')).json()).scopes_supported,[MCP_READ_SCOPE]);
});

test('M6 Panel: nur Lars sieht Verbindungen, gibt Kundendaten frei und trennt',async t=>{
  const f=await setup(t),ki=await f.connect(BOTH,'allow');
  const ask=(body,{owner=true,from=origin}={})=>handleMcpZugang(f.env,new Request(origin+MCP_ZUGANG_PATH,body?{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)}:{}),owner);
  assert.equal((await ask(null,{owner:false})).status,403);assert.equal((await ask({kundendaten:true},{owner:false})).status,403);
  assert.equal((await ask({kundendaten:true},{from:'https://evil.example'})).status,403);
  for(const body of [{kundendaten:'ja'},{kundendaten:true,trennen:'x'},{},[],{trennen:"' OR 1=1 --"}])assert.equal((await ask(body)).status,400,JSON.stringify(body));
  const state=await (await ask()).json();
  assert.deepEqual([state.eingerichtet,state.kundendaten,state.verbindungen.map(item=>item.art)],[true,false,['panel']]);
  const full=f.env.DB.sql.prepare('SELECT id FROM mcp_grants').get().id;assert.ok(!JSON.stringify(state).includes(full),'volle Kennung bleibt auf dem Server');
  assert.equal((await (await ask({kundendaten:true})).json()).kundendaten,true);
  assert.ok(JSON.stringify(await ki.call('panel_orders')).includes(PRIVATE));
  assert.deepEqual((await (await ask({trennen:state.verbindungen[0].id})).json()).verbindungen,[]);
  assert.equal((await ki.rpc('tools/list')).error,'invalid_token','getrennt wirkt sofort');
});

test('M7 Eigene Entwürfe ändern, fremde und veröffentlichte nicht',async t=>{
  const f=await setup(t),ki=await f.connect(MCP_DRAFT_SCOPE,'allow_draft');
  await ki.call('datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('eigen')});
  const changed=await ki.call('datenkern_entwurf_aendern',{tabelle:'dk_faq',kennung:'eigen',version:1,aenderungen:{answer:'Du bringst dein Auto vorbei. Wir prüfen es zusammen.'}});
  assert.equal(changed.result.structuredContent.version,2);
  const {updateEntry}=await import('../src/datenkern.mjs');
  await updateEntry(f.env.DB,{table:'dk_faq',id:'eigen',version:2,changes:{status:'aktiv'},actor:'betreiber',actorKind:'betreiber',now:new Date().toISOString()});
  const late=await ki.call('datenkern_entwurf_aendern',{tabelle:'dk_faq',kennung:'eigen',version:3,aenderungen:{answer:'Heimlich geändert, ohne dass Lars es sieht.'}});
  assert.equal(late.result.isError,true);
  assert.match(f.env.DB.sql.prepare("SELECT answer FROM dk_faq WHERE id='eigen'").get().answer,/zusammen/);
});
