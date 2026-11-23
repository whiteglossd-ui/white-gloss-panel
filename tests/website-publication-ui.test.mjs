import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountWebsite} from '../dist/client/website.js';

const at='2026-11-23T22:00:00.000Z';
const confirmed={revision:7,hash:'a'.repeat(64),state:'delivered',active:false,detail:'Empfang und Prüfsumme bestätigt.',attemptedAt:at};
function catalog(publication={revision:0,hash:null,state:'unpublished',active:false,detail:'Noch keine Übertragung.',attemptedAt:null}){
  const service={name:'Testpflege',summary:'Gespeicherter Text',description:'Beschreibung',priceCents:10000,internalPriceCents:5000,slug:'testpflege',kind:'custom',status:'active',priceFrom:true,vehicleCategory:'kompakt'};
  const page={title:'Testseite',lead:'Gespeicherte Einleitung',body:'Text',showForm:true};
  const settings={name:'Testbetrieb',legalName:'Testbetrieb',email:'test@example.invalid',website:'https://website.example.invalid'};
  return {revision:publication.revision,publication,services:[{id:'svc:test',version:1,status:'active',slug:'testpflege',updatedAt:at,publishedAt:at,draft:{...service},published:{...service},changes:[]}],pages:[{id:'page:test',version:1,status:'draft',slug:'testseite',serviceId:'svc:test',updatedAt:at,publishedAt:null,draft:page,published:null,changes:[{field:'title'}]}],settings:{version:1,updatedAt:at,publishedAt:at,draft:{...settings},published:{...settings},changes:[]}};
}
function globalValue(t,key,value){const old=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});}
async function fixture(t,{initial=catalog(),respond,synthetic=false}={}){
  const dom=new JSDOM('<main id="website"></main>',{url:'https://panel.example.invalid'}),w=dom.window,root=w.document.querySelector('main');
  t.after(()=>w.close());globalValue(t,'window',w);
  const calls=[],toasts=[],confirms=[];let state=structuredClone(initial),pending=0;
  w.confirm=message=>{confirms.push(message);return true;};
  const fakeFetch=async(path,options={})=>{
    pending++;
    try{
      assert.equal(path,'/api/website-catalog');
      const payload=options.body?JSON.parse(options.body):undefined;calls.push({method:options.method??'GET',payload});
      const value=await respond?.(payload,{get state(){return state;},set state(value){state=structuredClone(value);}});
      return value instanceof Response?value:Response.json(value??(payload?{catalog:state,message:'Entwurf gespeichert.'}:state));
    }finally{pending--;}
  };
  const api=async(name,payload)=>{
    const response=await fakeFetch('/api/'+name,{method:payload?'POST':'GET',headers:{'Content-Type':'application/json'},body:payload?JSON.stringify(payload):undefined});
    const body=await response.json();if(!response.ok)throw Error(body.error||'Anfrage fehlgeschlagen.');return body;
  };
  const options={api,synthetic,toast:message=>toasts.push(message)};
  await mountWebsite(root,options);
  const settle=async()=>{for(let n=0;n<100;n++){await new Promise(resolve=>setTimeout(resolve,2));if(!pending){await new Promise(resolve=>setTimeout(resolve,2));if(!pending)return;}}throw Error('UI did not settle');};
  const click=async(selector)=>{const button=root.querySelector(selector);assert.ok(button,selector+' exists');button.click();await settle();};
  return {root,w,calls,toasts,confirms,options,settle,click};
}

test('confirmed delivery remains visibly inactive and technical data stays collapsed',async t=>{
  const f=await fixture(t,{initial:catalog(confirmed)});
  assert.deepEqual(f.calls.map(call=>call.method),['GET']);
  const status=f.root.querySelector('[data-publication-state=delivered]');assert.ok(status);
  assert.match(status.textContent,/Übertragen, noch nicht aktiv/);
  assert.match(status.textContent,/Aktivierung der Website-Inhalte folgt nach Übernahme des vollständigen Bestands/);
  assert.match(status.textContent,/Bisheriger Website-Stand/);
  const details=status.querySelector('details');assert.equal(details.open,false);
  assert.match(details.textContent,/a{64}/);
  assert.doesNotMatch(status.querySelector('.website-publication-heading').textContent,/a{64}|Revision 7/);
  assert.equal(f.root.querySelector('[data-retry-publish]'),null);
});

test('a legacy pushed flag is not presented as verified delivery or live activation',async t=>{
  const initial=catalog();delete initial.publication;initial.publish={pushed:true,created_at:at};
  const f=await fixture(t,{initial});
  assert.ok(f.root.querySelector('[data-publication-state=unknown]'));
  assert.match(f.root.textContent,/Empfang nicht bestätigt/);
  assert.doesNotMatch(f.root.textContent,/Übertragen, noch nicht aktiv|Website hat.*übernommen/);
});

test('transfer saves the service inputs and reports receipt instead of a misleading server success message',async t=>{
  const f=await fixture(t,{respond:payload=>payload?.action==='publish'?{catalog:catalog(confirmed),publication:confirmed,message:'Die Website ist live veröffentlicht.'}:undefined});
  await f.click('[data-open=service]');
  f.root.querySelector('[data-field=summary]').value='Neue Inhaltsfassung';
  assert.equal(f.root.querySelector('[data-save]').textContent,'Entwurf speichern');
  assert.equal(f.root.querySelector('[data-publish]').textContent,'Zur Website übertragen');
  await f.click('[data-publish]');
  const mutation=f.calls.find(call=>call.payload);assert.equal(mutation.payload.action,'publish');assert.equal(mutation.payload.content.summary,'Neue Inhaltsfassung');
  assert.match(f.confirms[0],/öffentliche Website bleibt.*unverändert/);
  assert.match(f.toasts.at(-1),/Übertragen – Aktivierung/);
  assert.doesNotMatch(f.toasts.at(-1),/live veröffentlicht/);
  assert.ok(f.root.querySelector('[data-publication-state=delivered]'));
});

test('failed receipt is escaped and retry targets exactly the displayed revision only once',async t=>{
  const failed={...confirmed,state:'failed',detail:'Antwort <img src=x onerror=alert(1)> konnte nicht bestätigt werden.'};
  let finish;
  const f=await fixture(t,{initial:catalog(failed),respond:payload=>payload?.action==='retry-publish'?new Promise(resolve=>{finish=()=>resolve({catalog:catalog(confirmed),publication:confirmed});}):undefined});
  assert.match(f.root.querySelector('.website-publication-error').textContent,/<img src=x/);
  assert.equal(f.root.querySelector('.website-publication-error img'),null);
  assert.equal(f.root.querySelector('[data-publish-site]'),null);
  const retry=f.root.querySelector('[data-retry-publish]');retry.click();
  assert.equal(retry.disabled,true);assert.equal(f.root.getAttribute('aria-busy'),'true');
  retry.dispatchEvent(new f.w.MouseEvent('click',{bubbles:true}));
  assert.deepEqual(f.calls.filter(call=>call.payload).map(call=>call.payload),[{action:'retry-publish',revision:7}]);
  finish();await f.settle();
  assert.equal(f.root.hasAttribute('aria-busy'),false);assert.ok(f.root.querySelector('[data-publication-state=delivered]'));
  assert.equal(f.root.querySelector('[data-retry-publish]'),null);
});

test('a newer pending catalog takes precedence over an older successful request in both status and toast',async t=>{
  const newer={...confirmed,revision:8,state:'pending',hash:'b'.repeat(64)};
  const f=await fixture(t,{respond:payload=>payload?.action==='publish-site'?{catalog:catalog(newer),publication:confirmed}:undefined});
  await f.click('[data-publish-site]');
  assert.ok(f.root.querySelector('[data-publication-state=pending]'));
  assert.match(f.toasts.at(-1),/Empfang wurde noch nicht bestätigt/);
  assert.doesNotMatch(f.toasts.at(-1),/Übertragen – Aktivierung/);
});

test('a durable pending revision can be retried after a crash before its hash was stored',async t=>{
  const pending={...confirmed,state:'pending',hash:null,attemptedAt:null};
  const f=await fixture(t,{initial:catalog(pending),respond:payload=>payload?.action==='retry-publish'?{catalog:catalog(confirmed),publication:confirmed}:undefined});
  assert.ok(f.root.querySelector('[data-retry-publish]'));
  assert.equal(f.root.querySelector('[data-publish-site]'),null);
  await f.click('[data-retry-publish]');
  assert.deepEqual(f.calls.filter(call=>call.payload).map(call=>call.payload),[{action:'retry-publish',revision:7}]);
  assert.ok(f.root.querySelector('[data-publication-state=delivered]'));
});

test('saving a draft does not start a transfer and an unsuccessful save preserves typed inputs',async t=>{
  let attempts=0;
  const f=await fixture(t,{initial:catalog(confirmed),respond:(payload,context)=>{
    if(payload?.action!=='save-draft')return;
    attempts++;if(attempts===1)return Response.json({error:'Die Fassung wurde inzwischen geändert.'},{status:409});
    const next=structuredClone(context.state);next.services[0].draft.summary=payload.content.summary;next.services[0].changes=[{field:'summary'}];context.state=next;
    return {catalog:next,message:'Entwurf gespeichert. Die Website ist unverändert.'};
  }});
  await f.click('[data-open=service]');const input=f.root.querySelector('[data-field=summary]');input.value='Nicht verlieren';
  await f.click('[data-save]');
  assert.equal(f.root.querySelector('[data-field=summary]'),input);assert.equal(input.value,'Nicht verlieren');assert.equal(input.disabled,false);
  assert.match(f.root.querySelector('[data-website-error]').textContent,/inzwischen geändert/);
  assert.equal(f.toasts.length,0);
  await f.click('[data-save]');
  assert.deepEqual(f.calls.filter(call=>call.payload).map(call=>call.payload.action),['save-draft','save-draft']);
  assert.ok(f.root.querySelector('[data-publication-state=delivered]'));
  assert.match(f.toasts.at(-1),/Entwurf gespeichert/);
});

test('refresh reloads the stored status without publishing and read errors are visible',async t=>{
  let reads=0;
  const f=await fixture(t,{respond:payload=>{
    if(payload)return;
    reads++;if(reads===1)return catalog({...confirmed,state:'pending'});if(reads===2)return catalog(confirmed);
    return Response.json({error:'Status konnte nicht geladen werden.'},{status:503});
  }});
  await f.click('[data-refresh]');assert.ok(f.root.querySelector('[data-publication-state=delivered]'));
  await f.click('[data-refresh]');assert.match(f.root.querySelector('[data-website-error]').textContent,/Status konnte nicht geladen/);
  assert.deepEqual(f.calls.map(call=>call.method),['GET','GET','GET']);
});

test('settings data view uses the settings identity and preserves unsaved form input',async t=>{
  const f=await fixture(t,{respond:payload=>payload?.action==='preview'?{snapshot:{settings:{name:'Gespeicherter Name'},preview:true},message:'Vorschau'}:undefined});
  await f.click('[data-tab=kontakt]');
  const input=f.root.querySelector('[data-field=name]');input.value='Noch nicht gespeichert';
  await f.click('[data-preview-settings]');
  assert.deepEqual(f.calls.at(-1).payload,{action:'preview',kind:'settings',id:'settings'});
  assert.equal(f.root.querySelector('[data-field=name]'),input);assert.equal(input.value,'Noch nicht gespeichert');
  const preview=f.root.querySelector('.website-preview');assert.match(preview.textContent,/Gespeicherte Inhaltsdaten/);assert.match(preview.textContent,/keine Layout-Vorschau/);assert.match(preview.textContent,/Gespeicherter Name/);
  assert.doesNotMatch(preview.querySelector('pre').textContent,/Noch nicht gespeichert/);
  assert.equal(f.root.querySelector('[data-preview-settings]').textContent,'Inhaltsdaten');
});

test('synthetic mode cannot transfer or retry even through dispatched clicks',async t=>{
  const f=await fixture(t,{initial:catalog({...confirmed,state:'failed'}),synthetic:true});
  const retry=f.root.querySelector('[data-retry-publish]');assert.equal(retry.disabled,true);
  retry.dispatchEvent(new f.w.MouseEvent('click',{bubbles:true}));await f.settle();
  await f.click('[data-open=service]');const transfer=f.root.querySelector('[data-publish]');assert.equal(transfer.disabled,true);
  transfer.dispatchEvent(new f.w.MouseEvent('click',{bubbles:true}));await f.settle();
  assert.deepEqual(f.calls.map(call=>call.method),['GET']);
});

test('remounting the editor does not leave a second active write handler',async t=>{
  const f=await fixture(t,{respond:payload=>payload?.action==='publish-site'?{catalog:catalog(confirmed),publication:confirmed}:undefined});
  await mountWebsite(f.root,f.options);
  await f.click('[data-publish-site]');
  assert.equal(f.calls.filter(call=>call.payload?.action==='publish-site').length,1);
  assert.equal(f.confirms.length,1);
});

test('two invalid prepared entries can be corrected in turn without reporting the old receipt as a new transfer',async t=>{
  const initial=catalog(confirmed),blockedMessage='Korrektur im Panel vorbereitet. Die Übertragung bleibt durch Testseite blockiert.';
  initial.services[0].draft.previewImage='javascript:old-image';initial.services[0].published.previewImage='javascript:old-image';
  initial.pages[0].status='active';initial.pages[0].draft.socialImage='javascript:old-social';initial.pages[0].published=structuredClone(initial.pages[0].draft);initial.pages[0].changes=[];
  initial.preparation={blocked:true,pending:false,issues:[
    {kind:'service',id:'svc:test',name:'Testpflege',message:'Vorschaubild: ungültiger Bildpfad.'},
    {kind:'page',id:'page:test',name:'Testseite',message:'Social-Media-Bild: ungültiger Bildpfad <img src=x onerror=alert(1)>.'},
  ]};
  const f=await fixture(t,{initial,respond:(payload,context)=>{
    if(!['publish','publish-page'].includes(payload?.action))return;
    const next=structuredClone(context.state),kind=payload.action==='publish'?'service':'page';
    const item=(kind==='service'?next.services:next.pages).find(item=>item.id===payload.id);
    item.draft=structuredClone(payload.content);item.published=structuredClone(payload.content);item.version++;item.changes=[];
    const issues=next.preparation.issues.filter(issue=>issue.kind!==kind||issue.id!==payload.id);
    next.preparation={blocked:issues.length>0,pending:issues.length>0,issues};
    if(!issues.length){next.revision=8;next.publication={...confirmed,revision:8,hash:'b'.repeat(64)};}
    context.state=next;
    return {catalog:next,preparation:next.preparation,message:issues.length?blockedMessage:'Katalogfassung übertragen.'};
  }});
  assert.equal(f.root.querySelector('.website-publication-badge').textContent,'Übertragung blockiert');
  assert.equal(f.root.querySelectorAll('.website-preparation-issues li').length,2);
  assert.match(f.root.querySelector('.website-preparation-issues').textContent,/Testpflege.*Vorschaubild.*Testseite.*Social-Media-Bild/s);
  assert.equal(f.root.querySelector('.website-preparation-issues img'),null);
  assert.match(f.root.querySelector('.website-publication-previous').textContent,/Bisheriger Übertragungsstand: Übertragen, noch nicht aktiv.*älteren Fassung/s);
  assert.equal(f.root.querySelector('[data-publish-site],[data-retry-publish]'),null);

  await f.click('[data-fix-kind=service]');
  assert.equal(f.root.querySelector('[data-editor=service]').dataset.id,'svc:test');
  assert.equal(f.root.querySelector('[data-save]').disabled,false);
  assert.equal(f.root.querySelector('[data-publish]').textContent,'Korrektur übernehmen');
  f.root.querySelector('[data-field=previewImage]').value='/images/service.webp';
  await f.click('[data-publish]');
  assert.match(f.confirms.at(-1),/Solange weitere Einträge ungültig sind, bleibt die Korrektur im Panel/);
  assert.equal(f.toasts.at(-1),blockedMessage);
  assert.doesNotMatch(f.toasts.at(-1),/Übertragen – Aktivierung/);
  assert.ok(f.root.querySelector('[data-publication-state=blocked]'));
  assert.equal(f.root.querySelectorAll('.website-preparation-issues li').length,1);
  assert.equal(f.root.querySelector('.website-publication-details dd').textContent,'7');

  await f.click('[data-fix-kind=page]');
  assert.equal(f.root.querySelector('[data-tab=seiten]').className,'primary');
  assert.equal(f.root.querySelector('[data-editor=page]').dataset.id,'page:test');
  assert.equal(f.root.querySelector('[data-save-page]').disabled,false);
  f.root.querySelector('[data-field=socialImage]').value='/images/page.webp';
  await f.click('[data-publish-page]');
  assert.equal(f.root.querySelector('.website-preparation-issues'),null);
  assert.equal(f.root.querySelector('.website-publication-previous'),null);
  assert.equal(f.root.querySelector('.website-publication-badge').textContent,'Übertragen, noch nicht aktiv');
  assert.match(f.toasts.at(-1),/Übertragen – Aktivierung/);
  assert.equal(f.root.querySelector('.website-publication-details dd').textContent,'8');
  assert.deepEqual(f.calls.filter(call=>call.payload).map(call=>[call.payload.action,call.payload.id]),[['publish','svc:test'],['publish-page','page:test']]);
});

test('a blocked settings entry opens its editable form and draft saving keeps the transfer blocked',async t=>{
  const initial=catalog();initial.preparation={blocked:true,pending:false,issues:[{kind:'settings',id:'settings',name:'Kontaktangaben',message:'E-Mail: ungültige Adresse.'}]};
  const f=await fixture(t,{initial,respond:(payload,context)=>{
    if(payload?.action!=='save-settings')return;
    const next=structuredClone(context.state);next.settings.draft=payload.content;next.settings.version++;context.state=next;
    return {catalog:next,preparation:next.preparation,message:'Entwurf gespeichert. Zur Korrektur der Katalogfassung die Angaben übernehmen.'};
  }});
  await f.click('[data-fix-kind=settings]');
  assert.equal(f.root.querySelector('[data-tab=kontakt]').className,'primary');
  assert.ok(f.root.querySelector('[data-editor=settings]'));
  assert.equal(f.root.querySelector('[data-publish-settings]').textContent,'Korrektur übernehmen');
  f.root.querySelector('[data-field=email]').value='corrected@example.invalid';
  await f.click('[data-save-settings]');
  assert.equal(f.root.querySelector('[data-field=email]').value,'corrected@example.invalid');
  assert.ok(f.root.querySelector('[data-publication-state=blocked]'));
  assert.match(f.toasts.at(-1),/^Entwurf gespeichert/);
  assert.deepEqual(f.calls.filter(call=>call.payload).map(call=>call.payload.action),['save-settings']);
  await f.click('[data-fix-kind=settings][data-fix-mode=seo]');
  assert.equal(f.root.querySelector('[data-tab=seo]').className,'primary');
  assert.ok(f.root.querySelector('[data-field=socialImage]'));
  assert.equal(f.root.querySelector('[data-publish-settings]').textContent,'Korrektur übernehmen');
});

test('reloaded local preparations require a new transfer instead of reusing the previous receipt',async t=>{
  const initial=catalog(confirmed);initial.preparation={blocked:true,pending:false,issues:[{kind:'service',id:'svc:test',name:'Testpflege',message:'Alte Inhaltsfassung korrigieren.'}]};
  const prepared=catalog(confirmed);prepared.preparation={blocked:false,pending:true,issues:[]};
  const next=catalog({...confirmed,revision:8,hash:'b'.repeat(64)});next.preparation={blocked:false,pending:false,issues:[]};
  const localMessage='Nur lokal vorbereitet und nicht übertragen. Ein anderer Eintrag hat die Übertragung dieser Aktion blockiert.';
  const f=await fixture(t,{initial,respond:(payload,context)=>{
    if(payload?.action==='publish'){
      context.state=prepared;
      // Another editor has repaired the other entry before the response catalog is read.
      return {catalog:prepared,preparation:{...initial.preparation,pending:true},message:localMessage};
    }
    if(payload?.action==='publish-site'){context.state=next;return {catalog:next,publication:next.publication,preparation:next.preparation};}
  }});
  await f.click('[data-fix-kind=service]');
  await f.click('[data-publish]');
  assert.equal(f.toasts.at(-1),localMessage);
  await f.click('[data-refresh]');
  assert.equal(f.root.querySelector('.website-publication-badge').textContent,'Änderungen vorbereitet');
  assert.match(f.root.querySelector('.website-publication-message').textContent,/noch nicht übertragen/);
  assert.match(f.root.querySelector('.website-publication-previous').textContent,/Bisheriger Übertragungsstand.*älteren Fassung/s);
  assert.equal(f.root.querySelector('[data-retry-publish]'),null);
  assert.equal(f.root.querySelector('[data-publish-site]').textContent,'Fassung übertragen');
  await f.click('[data-publish-site]');
  assert.deepEqual(f.calls.filter(call=>call.payload).map(call=>call.payload.action),['publish','publish-site']);
  assert.deepEqual(f.calls.at(-1).payload,{action:'publish-site'});
  assert.equal(f.root.querySelector('.website-publication-badge').textContent,'Übertragen, noch nicht aktiv');
  assert.equal(f.root.querySelector('.website-publication-previous'),null);
  assert.match(f.toasts.at(-1),/Übertragen – Aktivierung/);
});
