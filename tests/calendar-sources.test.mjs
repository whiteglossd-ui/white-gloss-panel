import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect} from '../src/worker.mjs';
import {calendarSourcesBackground} from '../server/calendar-sources.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',ROOT='/api/calendar-sources';
const future=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const event=(id='event-1',more={})=>({id,summary:'Familientermin',start:{dateTime:future(2)+'T09:00:00+01:00',timeZone:'Europe/Berlin'},end:{dateTime:future(2)+'T10:00:00+01:00'},...more});
async function fixture(t){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,21).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('asset')}};
  const app=await createApplication(env),raw=randomBytes(32).toString('hex');t.after(()=>env.DB.close());
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const call=(path=ROOT,body,headers={})=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,cookie:'__Host-wg-session='+raw,...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body)}));
  const connect=async()=>{for(const [key,value] of Object.entries({calendarOAuth:true,calendarReadApproved:true,calendarExpiresAt:Date.now()+3600000,calendarToken:await protect(env,'synthetic-access'),calendarRefreshToken:await protect(env,'synthetic-refresh')}))await setting(env,key,value);};
  const snapshot=async()=>{const result=await call(ROOT+'?from='+future(-2)+'&to='+future(20));assert.equal(result.status,200,await result.clone().text());return result.json();};
  return {env,call,connect,snapshot};
}
function google(t,events){const calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{url=new URL(url);calls.push({url,options});assert.equal(url.origin,'https://www.googleapis.com');assert.ok(!options.method||options.method==='GET');assert.equal(options.redirect,'manual');if(url.pathname.endsWith('/events'))return events(url,options);if(url.pathname.endsWith('/calendarList'))return Response.json({items:[{id:'family@example.invalid',summary:'Familie',accessRole:'reader'}]});const id=decodeURIComponent(url.pathname.split('/').at(-1));return Response.json({id,summary:'Familie',accessRole:'reader'});});return calls;}
async function add(f,providerId='family@example.invalid'){const response=await f.call(ROOT+'/source',{providerId,name:'Familie',color:'blue'});assert.equal(response.status,200,await response.clone().text());return (await response.json()).id;}

test('calendar cache is owner-only, local reads do not call providers and new Google read consent is required',async t=>{
  const f=await fixture(t);let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('no network expected');});
  const view=await f.snapshot();assert.deepEqual(view.events,[]);assert.equal(view.connection.readApproved,false);assert.equal(calls,0);
  assert.equal((await f.call(ROOT+'/available',{})).status,409);assert.equal(calls,0);
  assert.equal((await f.call(ROOT+'/available',{}, {origin:'https://wrong.example.invalid'})).status,403);
  assert.equal((await f.call(ROOT,undefined,{cookie:''})).status,401);
  assert.equal((await f.call(ROOT+'?test=true')).status,409);
  assert.equal((await f.call(ROOT+'?from=bad')).status,400);
  assert.equal((await f.call(ROOT+'?from=2026-02-31')).status,400);
});
test('selected calendars sync paginated events locally with source colors, timezone offsets and all-day dates',async t=>{
  const f=await fixture(t);await f.connect();const calls=google(t,url=>Response.json(url.searchParams.get('pageToken')?{items:[event('all-day',{start:{date:future(3)},end:{date:future(5)}})],nextSyncToken:'token-1'}:{items:[event(),event('own-order',{extendedProperties:{private:{whiteGlossOrder:randomUUID()}}})],nextPageToken:'page-2'}));
  assert.equal((await (await f.call(ROOT+'/available',{})).json()).items[0].name,'Familie');const id=await add(f);
  assert.equal((await f.call(ROOT+'/sync',{id})).status,200);
  const view=await f.snapshot();assert.equal(view.sources[0].color,'blue');assert.ok(view.sources[0].lastSuccessAt);assert.equal(view.events.length,2);assert.equal(view.events.find(e=>e.allDay).start,future(3));assert.equal(view.events.find(e=>!e.allDay).start,future(2)+'T08:00:00.000Z');assert.ok(view.events.every(e=>e.sourceName==='Familie'));assert.ok(!JSON.stringify(view).includes('token-1'));assert.equal(calls.filter(c=>c.url.pathname.endsWith('/events')).length,2);
  const before=calls.length;await f.snapshot();assert.equal(calls.length,before,'opening the calendar reads only its local cache');
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n,0);
});
test('incremental cancellations and 410 recovery replace only a completed cache; failed pages preserve prior events',async t=>{
  const f=await fixture(t);await f.connect();let phase=0;const calls=google(t,url=>{
    if(phase===0)return Response.json({items:[event()],nextSyncToken:'initial'});
    if(phase===1){assert.equal(url.searchParams.get('syncToken'),'initial');assert.equal(url.searchParams.has('timeMin'),false);return Response.json({items:[{id:'event-1',status:'cancelled'},event('event-2')],nextSyncToken:'delta'});}
    if(phase===2&&url.searchParams.has('syncToken'))return new Response('',{status:410});
    if(phase===2)return Response.json({items:[event('rebuilt')],nextSyncToken:'rebuilt-token'});
    if(url.searchParams.has('pageToken'))return new Response('private provider body',{status:503});
    return Response.json({items:[event('never-committed')],nextPageToken:'fail-next'});
  });const id=await add(f);assert.equal((await f.call(ROOT+'/sync',{id})).status,200);
  phase=1;assert.equal((await f.call(ROOT+'/sync',{id})).status,200);assert.equal((await f.snapshot()).events[0].id,id+':event-2');
  phase=2;assert.equal((await f.call(ROOT+'/sync',{id})).status,200);assert.equal((await f.snapshot()).events[0].id,id+':rebuilt');
  phase=3;assert.equal((await f.call(ROOT+'/sync',{id})).status,502);const view=await f.snapshot();assert.equal(view.events[0].id,id+':rebuilt');assert.match(view.sources[0].error,/bisherige Stand/);assert.ok(!JSON.stringify(view).includes('private provider body'));assert.ok(calls.every(c=>!c.options.body));
});
test('wrong source response, permission errors, invalid events and repeated page tokens never overwrite a good cache',async t=>{
  const f=await fixture(t);await f.connect();let mode='good';google(t,()=>mode==='good'?Response.json({items:[event()],nextSyncToken:'one'}):mode==='denied'?new Response('sensitive',{status:403}):mode==='bad-event'?Response.json({items:[event('invalid',{start:{date:'2026-02-31'},end:{date:'2026-03-04'}})],nextSyncToken:'bad'}):Response.json({items:[],nextPageToken:'same'}));
  const id=await add(f);assert.equal((await f.call(ROOT+'/sync',{id})).status,200);
  for(const value of ['denied','bad-event','repeated']){mode=value;assert.ok((await f.call(ROOT+'/sync',{id})).status>=400);assert.equal((await f.snapshot()).events[0].id,id+':event-1');}
  t.mock.method(globalThis,'fetch',async()=>Response.json({id:'not-selected',summary:'Wrong',accessRole:'reader'}));assert.equal((await f.call(ROOT+'/source',{providerId:'new@example.invalid',name:'Other',color:'green'})).status,502);
});
test('automatic sync is read-only, honors disabled sources and cadence, and a concurrent edit discards fetched data',async t=>{
  const f=await fixture(t);await f.connect();let started,release,block=false;const gate=new Promise(resolve=>{started=resolve;});let reads=0;
  google(t,async()=>{reads++;if(block){started();await new Promise(resolve=>{release=resolve;});}return Response.json({items:[event()],nextSyncToken:'token'});});const id=await add(f);
  assert.equal((await calendarSourcesBackground(f.env)).checked,1);assert.equal((await calendarSourcesBackground(f.env)).checked,0);assert.equal(reads,1);
  block=true;const sync=f.call(ROOT+'/sync',{id});await gate;assert.equal((await f.call(ROOT+'/sync',{id})).status,409);
  assert.equal((await f.call(ROOT+'/source',{id,name:'Ausgeblendet',color:'red',enabled:false,autoSync:false})).status,200);release();assert.equal((await sync).status,409);
  const view=await f.snapshot();assert.deepEqual(view.events,[]);assert.equal(view.sources[0].enabled,false);assert.equal((await calendarSourcesBackground(f.env,new Date(Date.now()+3600000))).checked,0);
});

test('synced event files expose Google Drive previews and follow changes and cancelled events',async t=>{
  const f=await fixture(t);await f.connect();
  const file={fileUrl:'https://drive.google.com/file/d/exampleFile123/view?resourcekey=test-key',title:'Terminmappe'};
  let entry=event('with-file',{attachments:[file,{title:'Fremd',fileId:'fakeexampleid',fileUrl:'https://example.invalid/a'}]});
  google(t,()=>Response.json({items:[entry],nextSyncToken:'delta'}));
  const id=await add(f),sync=async()=>{const res=await f.call(ROOT+'/sync',{id});assert.equal(res.status,200,await res.clone().text());};
  await sync();assert.deepEqual((await f.snapshot()).events[0].files,[{id:'exampleFile123',name:'Terminmappe',key:'test-key'}]);
  entry=event('with-file');await sync();assert.deepEqual((await f.snapshot()).events[0].files??[],[]);
  entry={id:'with-file',status:'cancelled'};await sync();assert.equal((await f.snapshot()).events.length,0);
});
