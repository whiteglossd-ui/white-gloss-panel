import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {customerAuthPage} from '../server/customer-auth.mjs';

async function boot(t,url,respond){
 const html=await customerAuthPage().text(),dom=new JSDOM(html,{url,runScripts:'outside-only'}),calls=[];
 t.after(()=>dom.window.close());
 dom.window.fetch=async(path,options)=>{calls.push({path,input:JSON.parse(options.body)});return respond(path,options);};
 dom.window.eval(await readFile(new URL('../public/customer-auth.js',import.meta.url),'utf8'));
 const $=selector=>dom.window.document.querySelector(selector);
 const submit=()=>{const form=$('form');form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));};
 const settle=()=>new Promise(resolve=>setTimeout(resolve,10));
 return {dom,$,calls,submit,settle};
}

test('setup landing removes fragment without network call, then verifies only on explicit submit',async t=>{
 const token='a'.repeat(64),ui=await boot(t,'https://panel.example.invalid/auth/customer#setup='+token,async()=>Response.json({returnTo:'/auth/customer?step=password'}));
 assert.equal(ui.dom.window.location.hash,'');assert.equal(ui.calls.length,0);
 assert.match(ui.$('h1').textContent,/Kundenkonto einrichten/);assert.equal(ui.$('[type=submit]').textContent,'Passwort einrichten');
 assert.ok(ui.$('[data-step=setup]'));
 ui.submit();ui.submit();await ui.settle();
 assert.equal(ui.calls.length,1);assert.equal(ui.calls[0].path,'/auth/customer/link');assert.deepEqual(ui.calls[0].input,{token});
 assert.ok(ui.$('[name=password]'));assert.equal(ui.$('[name=password]').autocomplete,'new-password');
 assert.ok(!ui.dom.window.document.body.textContent.includes(token));
});

test('expired link displays useful recovery without granting access or silently requesting emails',async t=>{
 const ui=await boot(t,'https://panel.example.invalid/auth/customer#setup='+'b'.repeat(64),async()=>Response.json({error:'Dieser Einrichtungslink ist abgelaufen oder bereits verwendet.'},{status:401}));
 ui.submit();await ui.settle();assert.match(ui.$('[role=status]').textContent,/abgelaufen oder bereits verwendet/);
 assert.equal(ui.calls.length,1);assert.equal(ui.$('[type=submit]').disabled,false);
 ui.$('[data-step=setup]').click();assert.equal(ui.calls.length,1);assert.ok(ui.$('[name=email]'));assert.match(ui.$('[type=submit]').textContent,/Bestätigungscode anfordern/);
});

test('expired link offers explicit replacement-link request with neutral feedback and no automatic send',async t=>{
 const ui=await boot(t,'https://panel.example.invalid/auth/customer#setup='+'c'.repeat(64),async(path)=>path.endsWith('/link')?Response.json({error:'Dieser Einrichtungslink ist abgelaufen oder bereits verwendet.'},{status:401}):Response.json({message:'Wenn Ihre E-Mail-Adresse berechtigt ist und noch kein Passwort hat, erhalten Sie einen neuen Einrichtungslink.'}));
 ui.submit();await ui.settle();ui.$('[data-step=renew]').click();assert.equal(ui.calls.length,1);
 ui.$('[name=email]').value='customer@example.invalid';assert.equal(ui.$('[type=submit]').textContent,'Einrichtungslink anfordern');
 ui.submit();ui.submit();await ui.settle();assert.equal(ui.calls.length,2);assert.equal(ui.calls[1].path,'/auth/customer/request');assert.deepEqual(ui.calls[1].input,{email:'customer@example.invalid',purpose:'setup-link'});
 assert.match(ui.$('[role=status]').textContent,/Wenn Ihre E-Mail-Adresse berechtigt/);assert.equal(ui.$('[name=code]'),null);assert.match(ui.$('h1').textContent,/E-Mail prüfen/);
});
