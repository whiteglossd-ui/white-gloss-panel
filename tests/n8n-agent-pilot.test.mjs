import test from 'node:test';
import assert from 'node:assert/strict';
import * as app from '../server/n8n-agent-pilot.mjs';

const origin='https://panel.white-gloss.de', url=origin+'/api/agent/n8n-pilot';
const n8n='https://n8n-example.srv0000000.hstgr.cloud',target=n8n+'/webhook/white-gloss-panel-agent-pilot-v1';
const env={WG_N8N_PILOT_ORIGIN:n8n,WG_N8N_PILOT_KEY:'test-only-not-a-real-key-12345678'};
const post=(body,requestOrigin=origin)=>new Request(url,{method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json'},body:JSON.stringify(body)});
const output={version:1,caseId:'interior',summary:'Golf, Innenaufbereitung in Horb',missing:['Fotos','Terminabgleich'],replyDraft:'Welcher Freitag passt dir? Resultat nur als Entwurf.'};

test('n8n-Pilot kennt nur freigeschaltete Server-Konfiguration',async()=>{
  assert.equal(typeof app.handleN8nPanelPilot,'function');
  const get=()=>new Request(url);
  assert.deepEqual(await (await app.handleN8nPanelPilot({},get(),true)).json(),{configured:false});
  assert.deepEqual(await (await app.handleN8nPanelPilot(env,get(),true)).json(),{configured:true});
  for(const unsafe of [n8n+'?send=1',n8n.replace('https:','http:'),'https://example.org',n8n+'#x',n8n+'/other']){
    assert.deepEqual(await (await app.handleN8nPanelPilot({...env,WG_N8N_PILOT_ORIGIN:unsafe},get(),true)).json(),{configured:false});
  }
});

test('Nur Betreiber, gleicher Ursprung, exakter Testfall und begrenzte Eingabe',async()=>{
  let called=0;const actual={...env,WG_N8N_PILOT_FETCH:()=>{called++;}};
  assert.equal((await app.handleN8nPanelPilot(actual,post({caseId:'interior'}),false)).status,403);
  assert.equal((await app.handleN8nPanelPilot(actual,post({caseId:'interior'},'https://example.org'),true)).status,403);
  assert.equal((await app.handleN8nPanelPilot(actual,post({caseId:'interior',orderId:'real-data-not-allowed'}),true)).status,400);
  assert.equal((await app.handleN8nPanelPilot(actual,post({caseId:'not-a-fixture'}),true)).status,400);
  assert.equal((await app.handleN8nPanelPilot(actual,post({caseId:'x'.repeat(200)}),true)).status,400);
  assert.equal(called,0);
});

test('Panel sendet nur einen serverseitigen fiktiven Fall und erhält einen reinen Entwurf',async()=>{
  let sent;
  const actual={...env,WG_N8N_PILOT_FETCH:(url,opts)=>{
    sent={url,opts};return Response.json(output);
  }};
  const result=await app.handleN8nPanelPilot(actual,post({caseId:'interior'}),true);
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{...output,testOnly:true});
  assert.equal(sent.url,target);
  assert.equal(sent.opts.redirect,'manual');
  assert.equal(new Headers(sent.opts.headers).get('x-white-gloss-pilot-key'),env.WG_N8N_PILOT_KEY);
  assert.deepEqual(JSON.parse(sent.opts.body),{
    version:1,caseId:'interior',testOnly:true,inquiry:{channel:'Website',vehicle:'VW Golf',service:'Innenaufbereitung',location:'Horb',photoCount:0,appointmentWish:'Freitag'}
  });
});

test('Redirects, zu grosse Antworten, fremde Fall-ID und Aktionen bleiben gesperrt',async()=>{
  for(const response of [
    new Response(null,{status:302,headers:{Location:'https://example.org'}}),
    Response.json({...output,replyDraft:'x'.repeat(10000)}),
    Response.json({...output,caseId:'unbekannt'}),
    Response.json({...output,send:true}),
    new Response('untrusted upstream diagnostic', {status:500})
  ]){
    const res=await app.handleN8nPanelPilot({...env,WG_N8N_PILOT_FETCH:()=>response},post({caseId:'interior'}),true);
    assert.equal(res.status,502);
    assert.doesNotMatch(await res.text(),/untrusted|example\.org/);
  }
});
