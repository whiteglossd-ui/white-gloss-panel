import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin,customer} from './harness.mjs';
import {createCustomerSetupLink} from '../server/customer-auth.mjs';
import {digest} from '../server/auth.mjs';

for(const browserName of ['chromium','firefox','webkit'])for(const width of [390,1440])test(`AUTH002 receipt setup ${browserName} ${width}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:900},identity:null,browserName,httpsTransport:true}),{page,env,origin}=f;
 assert.equal(f.transport,'native-https');
 await f.seedOrder({status:'Preise prüfen'});await f.seedOrder({source:{email:'foreign@example.invalid',name:'FOREIGN PRIVATE DATA'}});
 const url=await createCustomerSetupLink(env,customer,'synthetic-browser-receipt');
 const capture=async step=>{assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');await f.screenshot(`AUTH002-${browserName}-${width}-${step}`);};
 await page.goto(url).catch(()=>{throw Error('Synthetische Einrichtungsseite konnte nicht geöffnet werden.');});await page.getByRole('button',{name:'Passwort einrichten',exact:true}).waitFor();
 assert.ok(new URL(page.url()).hash==='','setup fragment must be removed from the browser URL');assert.equal((await env.DB.prepare('SELECT state FROM auth_customer_setup_links').first()).state,'active','GET does not consume setup token');
 assert.equal(f.requests.filter(request=>request.path==='/auth/customer/link').length,0);
 await capture('link');
 await page.getByRole('button',{name:'Passwort einrichten',exact:true}).click();await page.getByLabel('Neues Passwort',{exact:true}).waitFor();
 const browserCookies=await f.context.cookies(origin),setupCookieNames=browserCookies.map(cookie=>cookie.name);t.diagnostic(browserName+' setup cookie names '+JSON.stringify(setupCookieNames));assert.ok(setupCookieNames.includes('__Host-wg-setup'),'verified setup cookie must reach the browser');
 const browserSetup=browserCookies.find(cookie=>cookie.name==='__Host-wg-setup');assert.equal(browserSetup.secure,true);assert.equal(browserSetup.httpOnly,true);assert.equal(browserSetup.sameSite,'Strict');
 const browserGrant=await env.DB.prepare("SELECT 1 FROM auth_customer_setup_links WHERE setup_hash=? AND state='verified' AND grant_expires_at>?").bind(digest(browserSetup.value),Date.now()).first();t.diagnostic(browserName+' browser cookie matches active grant '+Boolean(browserGrant));assert.ok(browserGrant,'browser setup cookie must match an active server grant');
 await capture('password');
 const password='Synthetic browser account password';
 await page.getByLabel('Neues Passwort',{exact:true}).fill(password);await page.getByLabel('Passwort wiederholen',{exact:true}).fill(password);
 assert.equal(await page.locator('form').evaluate(form=>form.checkValidity()),true,'filled password form must pass browser validation');
 const saving=page.waitForResponse(response=>new URL(response.url()).pathname==='/auth/customer/password'&&response.request().method()==='POST');
 await page.getByRole('button',{name:'Passwort speichern',exact:true}).click();const saved=await saving;const saveResult=await saved.json();
 const inbound=f.requests.filter(request=>request.path==='/auth/customer/password').at(-1)?.authTransport;
 t.diagnostic(browserName+' password save HTTP '+saved.status()+' transport '+JSON.stringify(inbound));assert.equal(inbound?.nativeHttps,true);assert.equal(inbound?.setupGrantActive,true,'native HTTPS request must carry the matching unexpired setup grant');assert.equal(saved.status(),200,'password save failed: '+String(saveResult.error??saveResult.message??'unknown response'));
 await page.getByRole('button',{name:'Jetzt anmelden',exact:true}).waitFor();await capture('success');
 await page.getByRole('button',{name:'Jetzt anmelden',exact:true}).click();await page.getByLabel('E-Mail-Adresse',{exact:true}).fill(customer);await page.getByLabel('Passwort',{exact:true}).fill(password);await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Anmelden',exact:true}).click();
 await page.waitForURL(origin+'/kunde');await page.locator('.portal-hello').waitFor();assert.ok(!(await page.locator('body').textContent()).includes('FOREIGN PRIVATE DATA'));
 await capture('portal');
 await page.goto(url).catch(()=>{throw Error('Synthetische Einrichtungsseite konnte nicht geöffnet werden.');});await page.getByRole('button',{name:'Passwort einrichten',exact:true}).click();await page.getByRole('status').filter({hasText:'abgelaufen oder bereits verwendet'}).waitFor();await capture('used-link');
 assert.deepEqual(f.errors,[]);
});

test('AUTH003 expired receipt link at 320px offers safe self-service recovery',async t=>{
 const f=await browserFixture(t,{viewport:{width:320,height:900},identity:null}),{page,env}=f;
 await f.seedOrder();const url=await createCustomerSetupLink(env,customer,'synthetic-expired-receipt',Date.now()-86400001);
 // Expiration is checked on redemption, not by rendering the public landing page.
 await page.goto(url).catch(()=>{throw Error('Synthetische Einrichtungsseite konnte nicht geöffnet werden.');});await page.getByRole('button',{name:'Passwort einrichten',exact:true}).click();await page.getByRole('status').filter({hasText:'abgelaufen oder bereits verwendet'}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');await f.screenshot('AUTH003-320-expired');
 await page.getByRole('button',{name:'Neuen Einrichtungslink anfordern',exact:true}).click();await page.getByRole('button',{name:'Einrichtungslink anfordern',exact:true}).waitFor();
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_codes').first()).n,0,'opening recovery does not send an email');
 await f.screenshot('AUTH003-320-renewal');await page.getByLabel('E-Mail-Adresse',{exact:true}).fill(customer);await page.getByRole('button',{name:'Einrichtungslink anfordern',exact:true}).click();await page.getByRole('heading',{name:'Bitte E-Mail prüfen',exact:true}).waitFor();
 assert.equal((await env.DB.prepare('SELECT purpose,state FROM auth_customer_codes').first()).purpose,'setup-link');assert.equal((await env.DB.prepare('SELECT purpose,state FROM auth_customer_codes').first()).state,'queued');assert.deepEqual(f.errors,[]);
});
