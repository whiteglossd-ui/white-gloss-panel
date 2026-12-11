import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin,customer} from './harness.mjs';
import {createCustomerSetupLink} from '../server/customer-auth.mjs';
import {protect,setting} from '../src/worker.mjs';
import {digest} from '../server/auth.mjs';

for(const browserName of ['chromium','firefox','webkit'])for(const width of [390,1440])test(`AUTH002 receipt setup ${browserName} ${width}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:width===390?844:900},identity:null,browserName,httpsTransport:true}),{page,env,origin}=f;
 assert.equal(f.transport,'native-https');
 const order=await f.seedOrder({status:'Preise prüfen',source:{email:customer,name:'Synthetic target customer',vehicle:'EXACT REQUEST VEHICLE'}});
 await f.seedOrder({source:{email:customer,name:'Synthetic second customer request',vehicle:'OTHER OWN VEHICLE'}});
 await f.seedOrder({source:{email:'foreign@example.invalid',name:'FOREIGN PRIVATE DATA'}});
 const target='/kunde#'+order.id,url=await createCustomerSetupLink(env,customer,'synthetic-browser-receipt',Date.now(),target);
 const capture=async step=>{assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');await f.screenshot(`AUTH002-${browserName}-${width}-${step}`);};
 await page.goto(url).catch(()=>{throw Error('Synthetische Einrichtungsseite konnte nicht geöffnet werden.');});await page.getByRole('button',{name:'Passwort einrichten',exact:true}).waitFor();
 assert.ok(new URL(page.url()).hash==='','setup fragment must be removed from the browser URL');assert.equal((await env.DB.prepare('SELECT state FROM auth_customer_setup_links').first()).state,'active','GET does not consume setup token');
 assert.equal(f.requests.filter(request=>request.path==='/auth/customer/link').length,0);
 await capture('link');
 await page.getByRole('button',{name:'Passwort einrichten',exact:true}).click();await page.getByRole('button',{name:'Eigenes Passwort wählen',exact:true}).click();await page.getByLabel('Neues Passwort',{exact:true}).waitFor();
 const browserCookies=await f.context.cookies(origin),setupCookieNames=browserCookies.map(cookie=>cookie.name);t.diagnostic(browserName+' setup cookie names '+JSON.stringify(setupCookieNames));assert.ok(setupCookieNames.includes('__Host-wg-setup'),'verified setup cookie must reach the browser');
 const browserSetup=browserCookies.find(cookie=>cookie.name==='__Host-wg-setup');assert.equal(browserSetup.secure,true);assert.equal(browserSetup.httpOnly,true);assert.equal(browserSetup.sameSite,'Strict');
 const browserGrant=await env.DB.prepare("SELECT 1 FROM auth_customer_setup_links WHERE setup_hash=? AND state='verified' AND grant_expires_at>?").bind(digest(browserSetup.value),Date.now()).first();t.diagnostic(browserName+' browser cookie matches active grant '+Boolean(browserGrant));assert.ok(browserGrant,'browser setup cookie must match an active server grant');
 await capture('password');
 const password='Synthetic browser account password';
 await page.getByLabel('Neues Passwort',{exact:true}).fill(password);await page.getByLabel('Passwort wiederholen',{exact:true}).fill(password);
 if(width===1440)await page.getByRole('checkbox').check();
 assert.equal(await page.locator('form').evaluate(form=>form.checkValidity()),true,'filled password form must pass browser validation');
 const saving=page.waitForResponse(response=>new URL(response.url()).pathname==='/auth/customer/password'&&response.request().method()==='POST');
 await page.getByRole('button',{name:'Passwort speichern und weiter',exact:true}).click();const saved=await saving;
 const saveResult=f.requests.filter(request=>request.path==='/auth/customer/password').at(-1)?.authResult;
 const inbound=f.requests.filter(request=>request.path==='/auth/customer/password').at(-1)?.authTransport;
 t.diagnostic(browserName+' password save HTTP '+saved.status()+' transport '+JSON.stringify(inbound));assert.equal(inbound?.nativeHttps,true);assert.equal(inbound?.setupGrantActive,true,'native HTTPS request must carry the matching unexpired setup grant');assert.equal(saved.status(),200,'the native password response succeeds');assert.equal(saveResult?.status,200);
 assert.equal(saveResult.returnTo,target,'password response retains the exact request destination');
 const cookieHeaders=saveResult.cookies;
 assert.ok(cookieHeaders.some(header=>header.name==='__Host-wg-session'&&!header.cleared)&&cookieHeaders.some(header=>header.name==='__Host-wg-setup'&&header.cleared),'native response carries separate session and setup-clear cookies');
 const wireCookies=(await saved.headersArray()).filter(header=>header.name.toLowerCase()==='set-cookie');
 assert.ok(wireCookies.some(header=>header.value.startsWith('__Host-wg-session='))&&wireCookies.some(header=>header.value.startsWith('__Host-wg-setup=')&&header.value.includes('Max-Age=0')),'the browser receives separate native session and setup-clear headers');
 await page.waitForURL(origin+target);await page.locator('.portal-hello').waitFor();assert.ok(!(await page.locator('body').textContent()).includes('FOREIGN PRIVATE DATA'));
 assert.match(await page.locator('.portal-hero').textContent(),/EXACT REQUEST VEHICLE/);
 assert.equal(f.requests.filter(request=>request.path==='/auth/customer/login').length,0,'password setup signs in without a second login');
 const afterCookies=await f.context.cookies(origin),sessionCookie=afterCookies.find(cookie=>cookie.name==='__Host-wg-session');
 assert.ok(sessionCookie?.secure&&sessionCookie.httpOnly&&sessionCookie.sameSite==='Lax','the new session is protected');
 const expectedSeconds=(width===1440?30:1)*86400;assert.ok(Math.abs(sessionCookie.expires-Date.now()/1000-expectedSeconds)<120,'the chosen stay-signed-in duration remains bounded');
 assert.ok(!afterCookies.some(cookie=>cookie.name==='__Host-wg-setup'),'the one-time setup grant is removed from the browser');
 const boundSession=await env.DB.prepare('SELECT 1 FROM auth_sessions s JOIN auth_customer_sessions b ON b.session_hash=s.hash JOIN auth_customer_credentials c ON c.email=s.email AND c.revision=b.revision WHERE s.hash=? AND s.email=?').bind(digest(sessionCookie.value),customer).first();
 assert.ok(boundSession,'the real browser session is bound to the new credential revision');
 await capture('success');
 await page.reload();await page.locator('.portal-hello').waitFor();await capture('portal');
 await page.goto(url).catch(()=>{throw Error('Synthetische Einrichtungsseite konnte nicht geöffnet werden.');});await page.getByRole('status').filter({hasText:'bereits eingerichtet'}).waitFor();assert.equal(await page.getByLabel('E-Mail-Adresse',{exact:true}).inputValue(),customer);await capture('used-link');
 assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM auth_sessions').first()).n,1,'reusing the consumed link creates no additional session');
 if(browserName==='chromium'){
  for(const [key,value] of Object.entries({sender:'test@example.invalid',emailVerified:true,sendApproved:true,resendKey:await protect(env,'synthetic-only')}))await setting(env,key,value);
  let onMail;const mailReceived=new Promise(resolve=>{onMail=resolve;});
  t.mock.method(globalThis,'fetch',async(address,options)=>{assert.equal(address,'https://api.resend.com/emails');onMail(JSON.parse(options.body));return Response.json({id:'synthetic-reset'});});
  await page.getByRole('button',{name:'Passwort vergessen?',exact:true}).click();
  await page.getByRole('button',{name:'Neuen Zugangslink anfordern'}).click();
  const mail=await mailReceived;assert.deepEqual(mail.to,[customer]);
  await page.goto(mail.text.match(/https:\/\/[^\s]+/)[0]);
  await page.getByRole('button',{name:'Passwort einrichten',exact:true}).click();
  await page.getByRole('button',{name:'Eigenes Passwort wählen'}).click();
  const next=password+' neu';await page.getByLabel('Neues Passwort',{exact:true}).fill(next);await page.getByLabel('Passwort wiederholen').fill(next);
  await page.getByRole('button',{name:'Passwort speichern und weiter'}).click();await page.locator('.portal-hello').waitFor();
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();await page.waitForURL(origin+'/auth/customer');
  await page.getByLabel('E-Mail-Adresse',{exact:true}).fill(' '+customer.toUpperCase()+' ');await page.getByLabel('Passwort',{exact:true}).fill(next);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();await page.locator('.portal-hello').waitFor();await page.reload();await page.locator('.portal-hello').waitFor();await capture('reset-login');
 }
 assert.deepEqual(f.errors,[]);
});

test('AUTH003 expired receipt link at 320px offers safe self-service recovery',async t=>{
 const f=await browserFixture(t,{viewport:{width:320,height:900},identity:null}),{page,env}=f;
 await f.seedOrder();const url=await createCustomerSetupLink(env,customer,'synthetic-expired-receipt',Date.now()-86400001);
 // Expiration is checked on redemption, not by rendering the public landing page.
 await page.goto(url).catch(()=>{throw Error('Synthetische Einrichtungsseite konnte nicht geöffnet werden.');});await page.getByRole('button',{name:'Passwort einrichten',exact:true}).click();await page.getByRole('status').filter({hasText:'abgelaufen oder bereits verwendet'}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');await f.screenshot('AUTH003-320-expired');
 await page.getByRole('button',{name:'Zugangsdaten per E-Mail anfordern',exact:true}).click();await page.getByRole('button',{name:'Zugangsdaten anfordern',exact:true}).waitFor();
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_codes').first()).n,0,'opening recovery does not send an email');
 await f.screenshot('AUTH003-320-renewal');await page.getByLabel('E-Mail-Adresse',{exact:true}).fill(customer);await page.getByRole('button',{name:'Zugangsdaten anfordern',exact:true}).click();await page.getByRole('heading',{name:'Bitte E-Mail prüfen',exact:true}).waitFor();
 assert.equal((await env.DB.prepare('SELECT purpose,state FROM auth_customer_codes').first()).purpose,'new-link');assert.equal((await env.DB.prepare('SELECT purpose,state FROM auth_customer_codes').first()).state,'queued');assert.deepEqual(f.errors,[]);
});

test('Betreibervorschau erhält die angemeldete Betreibersitzung',async t=>{
 const f=await browserFixture(t),order=await f.seedOrder();
 const session=async()=>(await f.context.cookies(f.origin)).find(c=>c.name==='__Host-wg-session')?.value;
 const before=await session();assert.ok(before);
 await f.page.goto(f.origin+'/kunde?vorschau='+order.id);await f.page.locator('.portal-preview').waitFor();
 assert.ok(await session()===before);
 const preview=await f.page.evaluate(async id=>{const response=await fetch('/api/portal/me?vorschau='+id);return response.ok&&(await response.json()).preview;},order.id);assert.equal(preview,true);
});
