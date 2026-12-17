import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {customerAuthPage} from '../server/customer-auth.mjs';

async function boot(t,url,respond,suggest=async()=>Response.json({error:'Kein Vorschlag.'},{status:401})){
 const html=await customerAuthPage().text(),dom=new JSDOM(html,{url,runScripts:'outside-only'}),calls=[],navigations=[];
 t.after(()=>dom.window.close());
 const suggestions=[];dom.window.fetch=async(path,options)=>{if(path==='/auth/customer/link-status')return Response.json({login:false});if(path==='/auth/customer/suggest'){suggestions.push(options);return suggest();}calls.push({path,input:JSON.parse(options.body)});return respond(path,options);};
 const location={get hash(){return dom.window.location.hash;},get href(){return dom.window.location.href;},get pathname(){return dom.window.location.pathname;},get search(){return dom.window.location.search;},replace(target){navigations.push(target);}};
 new dom.window.Function('location',await readFile(new URL('../public/customer-auth.js',import.meta.url),'utf8'))(location);
 const $=selector=>dom.window.document.querySelector(selector);
 const submit=()=>{const form=$('form');form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));};
 const settle=()=>new Promise(resolve=>setTimeout(resolve,10));
 return {dom,$,calls,suggestions,navigations,submit,settle};
}

test('setup landing removes fragment without redeeming, then verifies only on explicit submit',async t=>{
 const token='a'.repeat(64),ui=await boot(t,'https://panel.example.invalid/auth/customer#setup='+token,async()=>Response.json({returnTo:'/auth/customer?step=password'}));
 assert.equal(ui.dom.window.location.hash,'');assert.equal(ui.calls.length,0);
 assert.match(ui.$('h1').textContent,/Kundenkonto einrichten/);assert.equal(ui.$('[type=submit]').textContent,'Passwort einrichten');
 assert.ok(ui.$('[data-step=setup]'));
 ui.submit();ui.submit();await ui.settle();
 assert.equal(ui.calls.length,1);assert.equal(ui.calls[0].path,'/auth/customer/link');assert.deepEqual(ui.calls[0].input,{token,returnTo:'/kunde'});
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
 ui.$('[name=email]').value='customer@example.invalid';assert.equal(ui.$('[type=submit]').textContent,'Zugangsdaten anfordern');
 ui.submit();ui.submit();await ui.settle();assert.equal(ui.calls.length,2);assert.equal(ui.calls[1].path,'/auth/customer/request');assert.deepEqual(ui.calls[1].input,{email:'customer@example.invalid',purpose:'access-link',returnTo:'/kunde'});
 assert.match(ui.$('[role=status]').textContent,/Wenn Ihre E-Mail-Adresse berechtigt/);assert.equal(ui.$('[name=code]'),null);assert.match(ui.$('h1').textContent,/E-Mail prüfen/);
});

test('verified setup proceeds directly to the server-confirmed inquiry after password save',async t=>{
 const target='/kunde#11111111-1111-4111-8111-111111111111',password='Eine lange synthetische Testphrase';
 const ui=await boot(t,'https://panel.example.invalid/auth/customer?returnTo=%2Fkunde#setup='+'d'.repeat(64),async path=>Response.json(path.endsWith('/link')?{customerReturnTo:target,returnTo:'/auth/customer?step=password'}:{returnTo:target}));
 ui.submit();await ui.settle();assert.equal(new URL(ui.dom.window.location.href).searchParams.get('returnTo'),target);
 assert.equal(new URL(ui.dom.window.location.href).searchParams.get('step'),'password');assert.equal(ui.$('[name=remember]').checked,false);
 ui.$('[name=password]').value=password;ui.$('[name=confirmation]').value=password;ui.submit();ui.submit();await ui.settle();
 assert.equal(ui.calls.length,2);assert.deepEqual(ui.calls[1].input,{password,confirmation:password,returnTo:target,remember:false});
 assert.deepEqual(ui.navigations,[target]);assert.equal(ui.$('[data-step=login]')?.textContent,'Zur Anmeldung','no second login step is introduced');
});

test('reset keeps inquiry context through code verification and uses only the server redirect',async t=>{
 const target='/kunde#22222222-2222-4222-8222-222222222222',password='Noch eine lange synthetische Testphrase';
 const ui=await boot(t,'https://panel.example.invalid/auth/customer?step=reset&returnTo='+encodeURIComponent(target),async path=>Response.json(path.endsWith('/password')?{returnTo:'/kunde'}:{message:'Synthetischer Code angefordert.'}));
 ui.$('[name=email]').value='kunde@example.invalid';ui.submit();await ui.settle();
 ui.$('[name=code]').value='123456';ui.submit();await ui.settle();ui.$('[name=password]').value=password;ui.$('[name=confirmation]').value=password;ui.$('[name=remember]').checked=true;ui.submit();await ui.settle();
 assert.deepEqual(ui.calls.map(call=>call.path),['/auth/customer/request','/auth/customer/verify','/auth/customer/password']);
 assert.ok(ui.calls.every(call=>call.input.returnTo===target));assert.equal(ui.calls[2].input.remember,true);
 assert.deepEqual(ui.navigations,['/kunde'],'the untrusted URL value is never used as the final redirect');
});

test('password errors retain the form and never navigate or silently submit a second login',async t=>{
 const ui=await boot(t,'https://panel.example.invalid/auth/customer?step=password',async()=>Response.json({error:'Der Einrichtungslink ist abgelaufen.'},{status:401}));
 ui.$('[name=password]').value='Eine lange synthetische Testphrase';ui.$('[name=confirmation]').value=ui.$('[name=password]').value;ui.submit();await ui.settle();
 assert.equal(ui.calls.length,1);assert.deepEqual(ui.navigations,[]);assert.match(ui.$('[role=status]').textContent,/abgelaufen/);assert.equal(ui.$('[type=submit]').disabled,false);assert.ok(ui.$('[name=password]'));
});

test('a lost password-save response explains the uncertain state and offers normal login without an automatic reset',async t=>{
 const ui=await boot(t,'https://panel.example.invalid/auth/customer?step=password',async()=>{throw Error('Network interrupted');});
 ui.$('[name=password]').value='Eine lange synthetische Testphrase';ui.$('[name=confirmation]').value=ui.$('[name=password]').value;ui.submit();await ui.settle();
 assert.equal(ui.calls.length,1);assert.deepEqual(ui.navigations,[]);assert.match(ui.$('[role=status]').textContent,/kann bereits gespeichert sein/);assert.match(ui.$('[role=status]').textContent,/gerade gewählten Passwort/);
 ui.$('[data-step=login]').click();assert.ok(ui.$('[name=email]'));assert.equal(ui.$('[name=password]').autocomplete,'current-password');assert.equal(ui.calls.length,1);
});

test('verified setup offers a server-generated 7-character password that is saved with one tap',async t=>{
 const target='/kunde#33333333-3333-4333-8333-333333333333',password='Kp4mX7a';
 const ui=await boot(t,'https://panel.example.invalid/auth/customer?returnTo=%2Fkunde#setup='+'e'.repeat(64),async path=>Response.json(path.endsWith('/link')?{customerReturnTo:target}:{returnTo:target}),async()=>Response.json({password,length:7}));
 ui.submit();await ui.settle();
 assert.equal(ui.suggestions.length,1);assert.equal(ui.$('form').dataset.action,'suggested');
 assert.equal(ui.$('[name=password]').value,password);assert.equal(ui.$('[name=password]').readOnly,true);assert.equal(ui.$('[name=confirmation]').value,password);
 assert.match(ui.$('[type=submit]').textContent,/übernehmen/);assert.ok(ui.$('[data-step=password]'),'own password remains possible');
 ui.submit();await ui.settle();
 assert.equal(ui.calls.at(-1).path,'/auth/customer/password');assert.deepEqual(ui.calls.at(-1).input,{password,confirmation:password,returnTo:target,remember:false});
 assert.deepEqual(ui.navigations,[target]);
});

test('switching to an own password keeps the 15-character form and can return to the suggestion',async t=>{
 const ui=await boot(t,'https://panel.example.invalid/auth/customer?step=password',async()=>Response.json({returnTo:'/kunde'}),async()=>Response.json({password:'Ab3cdEf'}));
 await ui.settle();assert.equal(ui.$('form').dataset.action,'suggested');
 ui.$('[data-step=password]').click();assert.equal(ui.$('[name=password]').minLength,15);assert.equal(ui.$('[name=password]').type,'password');
 ui.$('[data-step=suggested]').click();assert.equal(ui.$('[name=password]').value,'Ab3cdEf');
});

for(const status of [200,401])test(`a delayed password suggestion (${status}) keeps the login form and its input`,async t=>{
 const pending=Promise.withResolvers();
 const ui=await boot(t,'https://panel.example.invalid/auth/customer?step=password',async()=>Response.json({}),()=>pending.promise);
 ui.$('[data-step=login]').click();
 const email='customer@example.invalid',password='A synthetic login password';
 ui.$('[name=email]').value=email;
 ui.$('[name=password]').value=password;
 const body=status===200?{password:'Ab3cdEf'}:{error:'Der Einrichtungslink ist abgelaufen.'};
 pending.resolve(Response.json(body,{status}));
 await ui.settle();
 assert.equal(ui.$('form').dataset.action,'login');
 assert.equal(ui.$('[name=email]').value,email);
 assert.equal(ui.$('[name=password]').value,password);
 assert.equal(ui.calls.length,0);
});

test('a verified customer can start entering an own password while the suggestion is loading',async t=>{
 const pending=Promise.withResolvers();
 const ui=await boot(t,'https://panel.example.invalid/auth/customer?step=verify',async()=>Response.json({customerReturnTo:'/kunde'}),()=>pending.promise);
 ui.$('[name=email]').value='customer@example.invalid';
 ui.$('[name=code]').value='123456';
 ui.submit();
 await ui.settle();
 assert.equal(ui.$('form').dataset.action,'password');
 const password='A synthetic own password';
 ui.$('[name=password]').value=password;
 ui.$('[name=remember]').checked=true;
 pending.resolve(Response.json({password:'Ab3cdEf'}));
 await ui.settle();
 assert.equal(ui.$('form').dataset.action,'password');
 assert.equal(ui.$('[name=password]').value,password);
 assert.equal(ui.$('[name=remember]').checked,true);
 assert.ok(ui.$('[data-step=suggested]'),'the customer may still choose the suggestion');
});
