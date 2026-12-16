// Widget summary for the Claude connection: real application and SQLite, synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApplication} from '../server/application.mjs';
import {mcpConfig} from '../server/mcp-auth.mjs';
import {readWidget} from '../server/mcp-widget.mjs';
import {parseFeed,readWidgetNews} from '../server/widget-news.mjs';
import {fixture as base,origin,challenge,verifier} from './mcp-fixture.mjs';

const CLAUDE='synthetic-claude-client',CLAUDE_REDIRECT='https://claude.ai/api/mcp/auth_callback',NOW=Date.parse('2026-12-17T09:00:00Z');
async function fixture(t,{claude=CLAUDE}={}){
  const f=await base(t);
  Object.assign(f.env,{PANEL_MCP_CLAUDE_CLIENT_ID:claude,BUCKET:{get:async()=>{throw Error('Widget must not read files');}},ASSETS:{fetch:async()=>new Response('asset')}});
  await createApplication(f.env);
  const authorize=overrides=>f.call('/auth/mcp/authorize?'+new URLSearchParams({...f.params,code_challenge:challenge,client_id:CLAUDE,redirect_uri:CLAUDE_REDIRECT,...overrides}),null,{cookie:'owner'});
  const connect=async()=>{
    const page=await authorize({});assert.equal(page.status,200);const html=await page.text();
    const allowed=await f.call('/auth/mcp/authorize',{consent:/name="consent" value="([^"]+)"/.exec(html)[1],decision:'allow'},{cookie:'owner',origin});
    assert.equal(allowed.status,303);const target=new URL(allowed.headers.get('location'));assert.equal(target.origin+target.pathname,CLAUDE_REDIRECT);
    return {html,page,code:target.searchParams.get('code')};
  };
  const token=(code,overrides={})=>f.call('/auth/mcp/token',{grant_type:'authorization_code',client_id:CLAUDE,redirect_uri:CLAUDE_REDIRECT,resource:origin+'/mcp',code,code_verifier:verifier,...overrides});
  const rpc=async(access,method,params={})=>(await f.call('/mcp',JSON.stringify({jsonrpc:'2.0',id:1,method,params}),{'content-type':'application/json',accept:'application/json, text/event-stream',authorization:'Bearer '+access})).json();
  const run=(sql,...values)=>f.env.DB.prepare(sql).bind(...values).run();
  const order=async(wg,{status='Termin verbindlich',start,confirmed=true,synthetic=0,...data}={})=>{
    const id=randomUUID(),value={source:{name:'Kunde '+wg,vehicle:'Testwagen'},...(start?{appointment:{start,end:new Date(Date.parse(start)+7200000).toISOString(),duration:120,...(confirmed?{confirmation:{at:'2026-12-01'}}:{})}}:{}),...data};
    await run('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)',id,'WG-'+wg,status,JSON.stringify(value),'2026-12-16T12:00:00Z','test','seed',synthetic);return id;
  };
  const mail=async(subject,{from='mail@example.test',folder='INBOX',synthetic=0,read=false}={})=>{
    const id=randomUUID();await run(`INSERT INTO mail_messages(id,dedupe_key,synthetic,direction,folder,from_name,from_address,to_json,subject,text_body,received_at,imported_at) VALUES(?,?,?,'INBOUND',?,'Absender',?,'[]',?,'PRIVATE-BODY','2026-12-17T08:00:00Z','2026-12-17T08:00:00Z')`,id,id,synthetic,folder,from,subject);
    if(read)await run("INSERT INTO mail_message_state(message_id,read_at,updated_at) VALUES(?,'2026-12-17T08:30:00Z','2026-12-17T08:30:00Z') ON CONFLICT(message_id) DO UPDATE SET read_at=excluded.read_at",id);
    return id;
  };
  const whatsapp=async(key,body,at,synthetic=0)=>{const id=randomUUID();await run("INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id) VALUES(?,?,?,?,?,?,?,'text',?,?,?,'1')",id,id,synthetic,key,'PRIVATE-PHONE',key,'Chat '+key,body,at,at);return id;};
  return {...f,authorize,connect,token,rpc,run,order,mail,whatsapp};
}

test('Claude client is opt-in and cannot use a foreign callback or the ChatGPT client',async t=>{
  const f=await fixture(t);
  assert.deepEqual(mcpConfig(f.env).clients.map(client=>client.app),['chatgpt','claude']);
  for(const id of [undefined,'','short','test-client','with space in client'])assert.deepEqual(mcpConfig({...f.env,PANEL_MCP_CLAUDE_CLIENT_ID:id}).clients.map(client=>client.app),['chatgpt'],String(id));
  for(const overrides of [{redirect_uri:f.params.redirect_uri},{redirect_uri:'https://evil.example/callback'},{client_id:'test-client'},{client_id:'unknown-client-identifier'}])assert.equal((await f.authorize(overrides)).status,400);
  const {html,page,code}=await f.connect();
  assert.match(html,/mit Claude verbinden/);assert.match(html,/WhatsApp-Nachrichten, auch ohne Auftrag/);assert.doesNotMatch(html,/ChatGPT/);
  assert.match(page.headers.get('content-security-policy'),/form-action 'self' https:\/\/claude\.ai;/);
  assert.equal((await f.token(code,{client_id:'test-client',redirect_uri:f.params.redirect_uri})).status,400);
  const issued=await (await f.token(code)).json();assert.ok(issued.access_token);
  const refresh=client_id=>f.call('/auth/mcp/token',{grant_type:'refresh_token',client_id,resource:origin+'/mcp',refresh_token:issued.refresh_token});
  assert.equal((await refresh('test-client')).status,400);assert.equal((await refresh(CLAUDE)).status,200);
});
test('only the Claude connection can list and call the widget summary',async t=>{
  const f=await fixture(t),claude=(await (await f.token((await f.connect()).code)).json()).access_token,chatgpt=(await (await f.exchange(await f.grant())).json()).access_token;
  const names=async access=>(await f.rpc(access,'tools/list')).result.tools.map(tool=>tool.name);
  assert.ok((await names(claude)).includes('panel_widget'));assert.ok(!(await names(chatgpt)).includes('panel_widget'));
  const call={name:'panel_widget',arguments:{}};
  assert.equal((await f.rpc(chatgpt,'tools/call',call)).error.code,-32602);
  const result=(await f.rpc(claude,'tools/call',call)).result;assert.equal(result.isError,false);assert.equal(result.structuredContent.untrustedContent,true);
  // Removing the client ID ends existing Claude access; ChatGPT keeps working.
  delete f.env.PANEL_MCP_CLAUDE_CLIENT_ID;
  assert.equal((await f.rpc(claude,'tools/list')).error,'invalid_token');assert.ok((await names(chatgpt)).length);
});
test('widget summarizes the panel without hidden, synthetic or private data and changes nothing',async t=>{
  const f=await fixture(t);
  const later=await f.order('000002',{start:'2026-12-18T08:00:00Z'}),earlier=await f.order('000001',{start:'2026-12-17T08:00:00Z'}),past=await f.order('000003',{status:'Bezahlt',start:'2026-12-02T08:00:00Z'});
  await f.order('000004',{start:'2026-12-18T09:00:00Z',confirmed:false,status:'Angenommen'});await f.order('000005',{start:'2026-12-18T09:00:00Z',status:'Storniert'});
  await f.order('000006',{start:'2026-12-18T09:00:00Z',synthetic:1});await f.order('000007',{start:'2027-03-01T09:00:00Z'});
  const hidden=await f.order('000008',{start:'2026-12-18T09:00:00Z',trash:{deletedAt:'2026-12-10'}});
  const shown=await f.mail('Sichtbar');await f.mail('Gelesen',{read:true});await f.mail('Spam',{folder:'Spam'});await f.mail('Test',{synthetic:1});
  const linked=await f.mail('Papierkorb');await f.run("INSERT INTO mail_order_links VALUES(?,?,'a@example.test','2026-12-17')",linked,hidden);
  await f.run("INSERT INTO customers(id,search,data,version,created_at,updated_at,synthetic) VALUES('blocked','',?,1,'2026-12-01','2026-12-01',0)",JSON.stringify({name:'Gesperrt',emailKey:'blocked@example.test',phoneKey:'49999',recordsRestriction:{status:'blocked'}}));
  await f.mail('Gesperrt',{from:'Blocked@example.test'});
  await f.whatsapp('49111','erste','2026-12-17T07:00:00Z');const latest=await f.whatsapp('49111','zweite','2026-12-17T07:05:00Z');await f.whatsapp('49999','gesperrt','2026-12-17T07:06:00Z');await f.whatsapp('49222','test','2026-12-17T07:07:00Z',1);
  const state=()=>f.env.DB.sql.prepare('SELECT total_changes() n').get().n,before=state(),widget=await readWidget(f.env,NOW);
  assert.equal(state(),before);assert.equal(widget.today,'2026-12-17');
  assert.deepEqual(widget.appointments.items.map(item=>item.id),[past,earlier,later]);
  assert.equal(widget.orders.open,4);assert.ok(widget.orders.items.every(item=>item.nextStep&&item.wg!=='WG-000003'));
  assert.equal(widget.mail.unread,1);assert.deepEqual(widget.mail.items.map(item=>item.id),[shown]);
  assert.equal(widget.whatsapp.unread,2);assert.deepEqual(widget.whatsapp.items.map(({id,unread,preview})=>({id,unread,preview})),[{id:latest,unread:2,preview:'zweite'}]);
  assert.deepEqual(widget.news,{configured:false,available:false,source:null,items:[]});
  assert.doesNotMatch(JSON.stringify(widget),/PRIVATE|Gesperrt|gesperrt/);
});
test('a full panel stays below the transport limit and keeps upcoming appointments',async t=>{
  const f=await fixture(t),long='Ä'.repeat(400);
  for(let i=0;i<70;i++)await f.order(String(100000+i),{start:new Date(Date.parse(i<20?'2026-12-03T08:00:00Z':'2026-12-18T08:00:00Z')+i*60000).toISOString(),source:{name:long,vehicle:long}});
  for(let i=0;i<12;i++){await f.mail(long);await f.whatsapp('49'+i,long,'2026-12-17T07:00:00Z');}
  const widget=await readWidget(f.env,NOW);
  assert.ok(Buffer.byteLength(JSON.stringify(widget))<60000);assert.equal(widget.appointments.hasMore,true);
  assert.equal(widget.appointments.items.filter(item=>item.start>='2026-12-17').length,50);assert.equal(widget.mail.unread,12);assert.equal(widget.mail.items.length,8);
});
test('feeds accept RSS and Atom with https links only',()=>{
  const rss='<rss><channel><title>Kanal</title><link>https://news.example/</link><item><title><![CDATA[Eins & zwei]]></title><link>https://news.example/1</link><pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate></item><item><title>Unsicher</title><link>javascript:alert(1)</link></item><item><title>Alt</title><link>http://news.example/2</link></item></channel></rss>';
  assert.deepEqual(parseFeed(rss),[{title:'Eins & zwei',url:'https://news.example/1',publishedAt:'2026-12-16T10:00:00.000Z'}]);
  const atom='<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom</title><link rel="self" href="https://news.example/self"/><link href="https://news.example/a"/><updated>2026-12-16T10:00:00Z</updated></entry></feed>';
  assert.equal(parseFeed(atom)[0].url,'https://news.example/a');assert.throws(()=>parseFeed('<rss><item>'));
});
test('news use only the configured address, are cached and survive an outage',async t=>{
  const calls=[];let fail=false;
  t.mock.method(console,'warn',()=>{});
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push(String(url));assert.equal(options.redirect,'error');if(fail)throw Error('offline');return new Response('<rss><channel><item><title>Meldung</title><link>https://news.example/1</link></item></channel></rss>');});
  for(const value of [undefined,'','http://news.example/rss','https://user:pass@news.example/rss'])assert.equal((await readWidgetNews({PANEL_WIDGET_NEWS_URL:value},NOW)).configured,false);
  assert.equal(calls.length,0);
  const env={PANEL_WIDGET_NEWS_URL:'https://news.example/rss'};
  assert.equal((await readWidgetNews(env,NOW)).items.length,1);await readWidgetNews(env,NOW+60000);assert.equal(calls.length,1);
  fail=true;const kept=await readWidgetNews(env,NOW+31*60000);assert.equal(calls.length,2);assert.equal(kept.available,true);assert.equal(kept.items.length,1);
  const down=await readWidgetNews({...env},NOW);assert.deepEqual([down.configured,down.available,down.items.length],[true,false,0]);
});
