import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PanelDatabase} from '../server/storage.mjs';
import {trackPanelRevisions} from '../server/panel-revisions.mjs';
import {startPanelRefresh} from '../public/panel-refresh.js';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

test('revision observers preserve SQL change counts and row IDs, including writes inside existing triggers',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  db.sql.exec(`
    CREATE TABLE orders(id INTEGER PRIMARY KEY, label TEXT);
    CREATE TABLE saved_events(id INTEGER PRIMARY KEY);
    CREATE TRIGGER save_event AFTER INSERT ON orders BEGIN INSERT INTO saved_events VALUES(NEW.id+10); END;
    CREATE TABLE chat_threads(id INTEGER PRIMARY KEY,owner_read_id INTEGER,closed INTEGER,last_at TEXT,owner_seen_at TEXT);
    CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);
  `);
  const read=trackPanelRevisions(db.sql),initial=read();
  const insert=await db.prepare("INSERT INTO orders VALUES(7,'Anfrage')").run();
  assert.equal(insert.meta.changes,2);
  const counters=await db.prepare('SELECT changes() changes,total_changes() total,last_insert_rowid() rowid').first();
  assert.deepEqual({...counters},{changes:1,total:2,rowid:7});
  assert.equal(read().groups.state,initial.groups.state+1);
  assert.equal((await db.prepare("UPDATE orders SET label='fehlend' WHERE id=111").run()).meta.changes,0);
  assert.equal(read().groups.state,initial.groups.state+1);
  db.sql.exec("INSERT INTO chat_threads VALUES(1,0,0,'09:00','09:00'); INSERT INTO settings VALUES('status','aktiv')");
  const before=read();
  db.sql.exec("UPDATE chat_threads SET owner_seen_at='09:01'; UPDATE settings SET value='aktiv'");
  assert.deepEqual(read(),before);
  db.sql.exec("UPDATE chat_threads SET owner_read_id=1; UPDATE settings SET value='abgeschlossen'");
  const after=read();
  assert.equal(after.groups.chat,before.groups.chat+1);
  assert.equal(after.groups.state,before.groups.state+1);
  assert.equal(before.epoch,after.epoch);
  assert.deepEqual({...initial.groups,chat:after.groups.chat,state:after.groups.state},after.groups);
});

test('external commits and process restarts invalidate the snapshot without persistent revision triggers',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wg-refresh-')),path=join(dir,'panel.sqlite');
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const db=new PanelDatabase(path);
  let epoch;
  try{
    db.sql.exec('CREATE TABLE orders(id INTEGER PRIMARY KEY)');
    const read=trackPanelRevisions(db.sql);
    const initial=read(),other=new PanelDatabase(path);
    try{
      assert.equal(other.sql.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='trigger'").get().n,0);
      other.sql.exec('BEGIN; INSERT INTO orders VALUES(1)');
      assert.deepEqual(read(),initial);
      other.sql.exec('COMMIT');
      const committed=read();epoch=committed.epoch;
      assert.notEqual(epoch,initial.epoch);
      assert.deepEqual(committed.groups,initial.groups);
    }finally{other.close();}
  }finally{db.close();}
  const reopened=new PanelDatabase(path);
  try{
    assert.equal(reopened.sql.prepare('SELECT id FROM orders').get().id,1);
    const restarted=trackPanelRevisions(reopened.sql)();
    assert.notEqual(restarted.epoch,epoch);
    assert.equal(restarted.groups.state,0);
  }finally{reopened.close();}
});

test('revision probes require a live operator session and do not extend idle sessions',async t=>{
  const origin='https://panel.example.invalid',owner='owner@example.invalid',db=new PanelDatabase(':memory:');
  t.after(()=>db.close());
  const app=await createApplication({PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,2).toString('base64'),DB:db,BUCKET:{},ASSETS:{}});
  const call=(raw='',method='GET')=>app.fetch(new Request(origin+'/api/panel/changes',{method,headers:raw?{cookie:'__Host-wg-session='+raw}:{}}));
  const now=Date.now(),last=now-600000;
  async function session(raw,email,expiresAt){
    await db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,expiresAt,last).run();
    return raw;
  }
  assert.equal((await call()).status,401);
  assert.equal((await call(await session('a'.repeat(64),owner,now-1))).status,401);
  assert.equal((await call(await session('b'.repeat(64),'kunde@example.invalid',now+600000))).status,403);
  const cookie=await session('c'.repeat(64),owner,now+600000);
  const response=await call(cookie);
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const snapshot=await response.json();
  assert.equal(typeof snapshot.epoch,'string');assert.equal(typeof snapshot.groups.whatsapp,'number');
  assert.equal((await call(cookie,'POST')).status,405);
  assert.equal((await db.prepare('SELECT last_at FROM auth_sessions WHERE hash=?').bind(digest(cookie)).first()).last_at,last);
});

function fakeTab(t){
  const win=new EventTarget(),doc=new EventTarget(),sw=new EventTarget(),nav={onLine:true,serviceWorker:sw};
  doc.hidden=false;win.CustomEvent=CustomEvent;
  for(const [key,value] of Object.entries({window:win,document:doc,navigator:nav})){
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key];});
  }
  t.mock.timers.enable({apis:['setTimeout']});
  const tick=async ms=>{t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve));};
  const push=type=>sw.dispatchEvent(new MessageEvent('message',{data:{type}}));
  const changes=[];
  win.addEventListener('wg-panel-change',event=>changes.push(event.detail.groups));
  return {win,doc,nav,push,tick,changes};
}

test('overlapping wakeups share a read and hidden or offline tabs catch up after returning',async t=>{
  let refresh;t.after(()=>refresh?.stop());
  const {win,doc,nav,push,tick,changes}=fakeTab(t);
  const initial={epoch:'first',groups:{chat:0,whatsapp:0}},next={epoch:'first',groups:{chat:0,whatsapp:1}};
  let finish,reads=0;
  const waiting=new Promise(resolve=>{finish=resolve;}),applied=[];
  refresh=startPanelRefresh({initial,async read(){if(++reads===1)await waiting;return next;},async apply(groups){applied.push(groups);return [];}});
  await tick(0);assert.equal(reads,1);
  win.dispatchEvent(new Event('focus'));push('wg-incoming-message');refresh.areaChanged();
  await tick(30000);assert.equal(reads,1);
  doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));
  finish();await tick(120000);
  assert.deepEqual(applied,[]);assert.deepEqual(changes,[]);
  nav.onLine=false;doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));
  await tick(120000);assert.equal(reads,1);
  nav.onLine=true;win.dispatchEvent(new Event('online'));
  await tick(0);assert.equal(reads,2);assert.deepEqual(changes,[['whatsapp']]);
  assert.deepEqual(applied.map(group=>group.sort()),[['counts','whatsapp']]);
  push('unrelated');await tick(0);assert.equal(reads,2);
  push('wg-incoming-message');await tick(0);assert.equal(reads,3);assert.equal(applied.length,1);
  refresh.areaChanged();await tick(0);assert.deepEqual(applied.at(-1),['counts']);
  refresh.stop();push('wg-incoming-message');win.dispatchEvent(new Event('focus'));
  await tick(120000);assert.equal(reads,4);
});

test('failed reads and failed or deferred redraws retry without losing changes or repeating notifications',async t=>{
  let refresh;t.after(()=>refresh?.stop());
  const {tick,changes}=fakeTab(t),initial={epoch:'one',groups:{state:0,chat:0}};
  let reads=0,restart=false;
  const batches=[];
  refresh=startPanelRefresh({
    initial,async read(){
      if(++reads===1)throw Error('offline');
      return {epoch:restart?'two':'one',groups:{state:1,chat:0}};
    },
    async apply(groups){
      batches.push(groups.sort());
      if(batches.length===1)throw Error('request failed');
      return batches.length===2?['redraw']:[];
    }
  });
  await tick(0);assert.equal(reads,1);assert.deepEqual(batches,[]);
  await tick(15000);assert.equal(reads,1);
  await tick(15000);assert.equal(reads,2);
  await tick(60000);await tick(15000);
  assert.deepEqual(changes,[['state']]);
  assert.deepEqual(batches,[['counts','state'],['counts','state'],['redraw']]);
  restart=true;await tick(15000);
  assert.deepEqual(changes.at(-1).sort(),['chat','state']);
  assert.deepEqual(batches.at(-1),['chat','state']);
});
