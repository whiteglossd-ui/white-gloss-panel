import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {combineInboxData,renderUnifiedInboxList,mountUnifiedInbox} from '../public/unified-inbox.js';

const threadId='00000000-0000-4000-8000-000000000002';
const chat={
  id:threadId,name:'Chat Kunde',wg:'WG-4711',vehicle:'VW Golf',
  last:{text:'Bitte zurückrufen'},lastAt:'2026-11-10T13:00:00Z',unread:2
};

test('messages lists WhatsApp and Panel chats by latest activity, including outgoing replies',()=>{
  const items=combineInboxData({
    mailbox:{messages:[{id:'ignored',subject:'Nur im Postfach'}]},
    chats:{threads:[chat]},
    whatsapp:{conversations:[{conversationKey:'4915123456789',senderPhone:'+4915123456789',profileName:'WhatsApp Kunde',lastBody:'Gerne am Freitag!',lastDirection:'outgoing',lastReceivedAt:'2026-11-10T10:00:00Z',lastAt:'2026-11-10T14:00:00Z',unread:1}]}
  });
  assert.deepEqual(items.map(item=>item.href),['#whatsapp=4915123456789','#chat='+threadId]);
  const html=renderUnifiedInboxList(items);
  assert.match(html,/Gerne am Freitag!/);
  assert.match(html,/aria-label="1 ungelesen"/);
  assert.match(html,/aria-label="2 ungelesen"/);
  assert.doesNotMatch(html,/Nur im Postfach/);
  for(const query of ['WG-4711','Golf','zurückrufen']){
    const result=renderUnifiedInboxList(items,{query});
    assert.ok(result.includes('#chat='+threadId),query);
    assert.doesNotMatch(result,/WhatsApp Kunde/);
  }
});

test('unread filter includes WhatsApp, excludes read threads and escapes previews',()=>{
  const items=combineInboxData({
    chats:{threads:[{...chat,unread:0}]},
    whatsapp:{conversations:[{conversationKey:'4915123456789',profileName:'<img src=x>',lastBody:'<script>alert(1)</script>',unread:1}]}
  });
  const html=renderUnifiedInboxList(items,{filter:'unread'});
  assert.match(html,/&lt;img src=x&gt;/);
  assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html,/<script>|Chat Kunde/);
});

function inboxFixture(t){
  const dom=new JSDOM('<main></main>',{url:'https://panel.example.invalid',pretendToBeVisual:true});
  const {window}=dom,{document}=window,root=document.querySelector('main');
  const cleanup=[];
  t.after(()=>{for(const action of cleanup)action();dom.window.close();});
  for(const [key,value] of Object.entries({window,document})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key]);
  }
  return {window,document,root,cleanup};
}

test('the message list recovers on reconnect even when the server revision is unchanged',async t=>{
  const {window,root,cleanup}=inboxFixture(t);
  let online=false;
  t.mock.method(globalThis,'fetch',async path=>{
    if(path==='/api/chats')return Response.json({threads:[chat]});
    return online?Response.json({conversations:[{conversationKey:'4915123456789',lastBody:'Neue Nachricht'}],unread:1}):Response.json({error:'Verbindung unterbrochen'},{status:503});
  });
  const inbox=mountUnifiedInbox(root);
  cleanup.push(()=>inbox.destroy());
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(root.querySelectorAll('.unified-inbox-item').length,1);
  assert.match(root.querySelector('[data-unified-status]').textContent,/unterbrochen/);
  online=true;window.dispatchEvent(new window.Event('online'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(root.querySelectorAll('.unified-inbox-item').length,2);
  assert.equal(root.querySelector('[data-unified-status]').textContent,'2 Unterhaltungen');
});

test('only the currently visible WhatsApp thread acknowledges its read-through cursor',async t=>{
  const {window,document,root,cleanup}=inboxFixture(t);
  const keys=['4915111111111','4915222222222'];
  const conversations=keys.map(conversationKey=>({conversationKey,senderPhone:'+'+conversationKey,unread:1,matches:[]}));
  const reads=[],slow=Promise.withResolvers();
  let hidden=false;
  Object.defineProperty(document,'hidden',{get:()=>hidden});
  t.mock.method(globalThis,'fetch',async(path,init={})=>{
    const url=new URL(path,window.location.origin);
    if(url.pathname==='/api/chats')return Response.json({threads:[]});
    if(url.searchParams.has('list'))return Response.json({conversations,unread:2});
    if(url.pathname==='/api/whatsapp/read'){reads.push(JSON.parse(init.body));return Response.json({unread:1});}
    const key=url.searchParams.get('conversation');
    assert.ok(keys.includes(key),url.pathname);
    if(key===keys[0])await slow.promise;
    return Response.json({
      conversations:conversations.filter(thread=>thread.conversationKey===key),suggestions:[],orders:[],settings:{},
      messages:[{id:'in-'+key,body:'Eingang',direction:'incoming',messageType:'text'},{id:'out-'+key,body:'Antwort',direction:'outgoing',messageType:'text'}],
      readThroughId:'in-'+key
    });
  });
  const inbox=mountUnifiedInbox(root,{conversationKey:keys[0]});
  cleanup.push(()=>inbox.destroy());
  hidden=true;inbox.select(null,keys[1]);
  slow.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(root.querySelector('.whatsapp-thread-head').textContent,new RegExp(keys[1]));
  assert.deepEqual(reads,[]);
  hidden=false;document.dispatchEvent(new window.Event('visibilitychange'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(reads,[{conversationKey:keys[1],throughId:'in-'+keys[1]}]);
});
