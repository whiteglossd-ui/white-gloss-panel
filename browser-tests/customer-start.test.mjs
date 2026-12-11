// Real application and native HTTPS cookies in genuine Linux GitHub CI only.
// All requests, accounts, provider replies and uploaded images are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {browserFixture,customer} from './harness.mjs';
import {createCustomerSetupLink} from '../server/customer-auth.mjs';
import {digest} from '../server/auth.mjs';
import {getOrder,protect,setting} from '../src/worker.mjs';

const secret='synthetic-customer-start-hub-secret-at-least-32-characters';
const password='Synthetic customer start password only';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64');
const inquiry=(id,changes={})=>({id,intake_version:1,customer_name:'Synthetische Kundenanfrage',phone:'',email:customer,vehicle:'Testmarke Wunschmodell',vehicle_make:'Testmarke',vehicle_model:'Wunschmodell',package_id:'rundum-service',class_id:'',extra_ids:[],city_slug:'',note:'TEST · Lackschaden und Innenraum gemeinsam ansehen.',total_cents:0,pickup_cents:0,preferred_date:'2035-10-20',preferred_slot:'',address:'',review_email_consent:false,request_kind:'rundum-service',requested_services:['Fahrzeugaufbereitung','Smart Repair'],pickup_requested:true,...changes});
const agreement=order=>({status:order.status,source:order.source,assessment:order.assessment,offer:order.offer,appointment:order.appointment,acceptance:order.acceptance});

async function configureReceipt(t,f){
  for(const [key,value] of [['numberAudit',true],['hubVerified',true],['websiteBaseline',{maxId:0}],['emailVerified',true],['sendApproved',true],['sender','synthetic@example.invalid']])await setting(f.env,key,value);
  await setting(f.env,'hubKey',await protect(f.env,secret));await setting(f.env,'resendKey',await protect(f.env,'synthetic-customer-start-provider'));
  const mails=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.resend.com/emails','only the isolated email provider fixture is contacted');
    const payload=JSON.parse(options.body);assert.deepEqual(payload.to,[customer]);
    assert.ok(await f.env.DB.prepare('SELECT 1 FROM orders WHERE lower(json_extract(data,\'$.source.email\'))=?').bind(customer).first(),'the inquiry is durable before the mail provider is invoked');
    mails.push(payload);return Response.json({id:'synthetic-customer-start-mail-'+mails.length});
  });
  // Keep native transport and the real application, while avoiding 25-second polls
  // in the CI fixture. File bodies and cookies are never synthesized or replaced.
  await f.page.route('**/api/kundenchat/**',route=>{const url=new URL(route.request().url());if(url.searchParams.has('wait'))url.searchParams.set('wait','0');return route.continue({url:url.href});});
  return mails;
}

async function intake(f,input){
  const response=await f.app.fetch(new Request(f.origin+'/api/website/intake',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify({inquiry:input})}));
  assert.equal(response.status,200);const result=await response.json();assert.equal(result.saved,true);assert.equal(result.emailStatus,'accepted','provider acceptance is distinct from delivery');
  const row=await f.env.DB.prepare('SELECT id FROM orders WHERE website_id=?').bind(String(input.id)).first();assert.ok(row);
  const order=await getOrder(f.env,row.id);assert.equal(order.wg,result.reference,'the receipt and saved inquiry share the same reference');return order;
}

function accessURL(mail,origin,setup){
  assert.match(mail.text,/unverbindlich/);assert.match(mail.text,/keinen verbindlichen Auftrag oder Termin/);assert.equal(mail.attachments,undefined);
  const urls=[...mail.text.matchAll(/https:\/\/\S+/g)].map(match=>new URL(match[0]));
  const url=urls.find(value=>value.origin===origin&&value.pathname==='/auth/customer'&&(setup?value.hash.startsWith('#setup='):!value.hash&&!value.searchParams.has('step')));
  assert.ok(url,'the actual combined receipt contains the expected access route');return url;
}

// Since 2026-11-28 the receipt carries the generated 7-character password instead of a setup link.
function mailedPassword(mail){const value=/^Passwort: ([A-Za-z2-9]{7})$/m.exec(mail.text)?.[1];assert.ok(value,'the receipt carries readable access data');assert.ok(!mail.text.includes('#setup='));return value;}
async function loginFromMail(f,url,email,value,target){
  const {page}=f;await page.goto(url.href??url);
  await page.getByLabel('E-Mail-Adresse',{exact:true}).fill(email);await page.getByLabel('Passwort',{exact:true}).fill(value);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  if(target){await page.waitForURL(f.origin+target);}else await page.waitForURL(url=>url.pathname==='/kunde');
  await page.locator('.portal-hero').waitFor();
}

async function nativeSession(f,email){
  const cookies=await f.context.cookies(f.origin),session=cookies.find(cookie=>cookie.name==='__Host-wg-session');
  assert.ok(session?.httpOnly&&session.secure&&session.sameSite==='Lax','native setup response creates a protected session');
  assert.ok(!cookies.some(cookie=>cookie.name==='__Host-wg-setup'&&cookie.value),'no setup cookie remains');
  assert.ok(await f.env.DB.prepare('SELECT 1 FROM auth_sessions s JOIN auth_customer_sessions b ON b.session_hash=s.hash JOIN auth_customer_credentials c ON c.email=s.email AND c.revision=b.revision WHERE s.hash=? AND s.email=?').bind(digest(session.value),email).first(),'the browser session belongs to the verified customer and credential revision');
}

async function choosePassword(f,url,target,value=password,onForm){
  const {page}=f;
  await page.goto(url.href??url).catch(()=>{throw Error('Synthetic setup page could not be opened.');});
  await page.getByRole('button',{name:'Passwort einrichten',exact:true}).waitFor();assert.equal(new URL(page.url()).hash,'','the bearer fragment is removed before interaction');
  await page.getByRole('button',{name:'Passwort einrichten',exact:true}).click();
  await page.getByRole('button',{name:'Eigenes Passwort wählen',exact:true}).click();await page.getByLabel('Neues Passwort',{exact:true}).waitFor();
  if(onForm)await onForm();
  await page.getByLabel('Neues Passwort',{exact:true}).fill(value);await page.getByLabel('Passwort wiederholen',{exact:true}).fill(value);
  const saved=page.waitForResponse(response=>new URL(response.url()).pathname==='/auth/customer/password'&&response.request().method()==='POST');
  await page.getByRole('button',{name:'Passwort speichern und weiter',exact:true}).click();const response=await saved;assert.equal(response.status(),200);
  const result=f.requests.filter(request=>request.path==='/auth/customer/password').at(-1)?.authResult;
  assert.equal(result?.status,200);assert.equal(result.returnTo,target);await page.waitForURL(f.origin+target);await page.locator('.portal-hero').waitFor();
}

async function capture(f,width,step){
  await mkdir('test-results',{recursive:true});await f.page.evaluate(()=>document.fonts.ready);
  assert.ok(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'customer start has no horizontal overflow');
  await f.screenshot(`START001-${width}-${step}`);
  if(step==='request'){
    await f.page.locator('.portal-hero').evaluate(node=>window.scrollTo({top:Math.max(0,scrollY+node.getBoundingClientRect().top-80),left:0,behavior:'instant'}));
    await f.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const heading=await f.page.locator('.portal-hero h2').boundingBox();assert.ok(heading&&heading.y>=0&&heading.y+heading.height<900,'the request heading remains fully visible');
  }
  if(step==='request'||step==='password'&&width===1440){
    const bytes=await f.page.screenshot({path:`test-results/review-kundenstart-${width}-${step}.jpg`,type:'jpeg',quality:65,fullPage:false});assert.ok(bytes.length<=300000);
  }
}

for(const width of [320,390,1440])test(`START001 combined receipt opens exact own inquiry, additions and photos ${width}`,async t=>{
  const f=await browserFixture(t,{viewport:{width,height:900},identity:null,httpsTransport:true}),{page,env,origin}=f,mails=await configureReceipt(t,f);
  const input=inquiry(width),order=await intake(f,input),target='/kunde#'+order.id;
  // A newer own request with pending work must not steal the receipt destination.
  await f.seedOrder({source:{email:customer,name:'Synthetische zweite Anfrage',vehicle:'ANDERES EIGENES FAHRZEUG'}});
  const foreign=await f.seedOrder({source:{email:'foreign@example.invalid',name:'FOREIGN PRIVATE CUSTOMER',vehicle:'FOREIGN PRIVATE VEHICLE'}});
  await intake(f,input);assert.equal(mails.length,1,'replaying the stored inquiry sends no second receipt');
  const access=accessURL(mails[0],origin,false),mailed=mailedPassword(mails[0]);assert.equal(access.searchParams.get('returnTo'),target);
  await page.goto(access.href);await page.getByLabel('Passwort',{exact:true}).waitFor();await capture(f,width,'password');
  await loginFromMail(f,access,customer,mailed,target);await nativeSession(f,customer);
  await page.getByRole('heading',{name:'Eigenes Passwort festlegen'}).waitFor();
  assert.deepEqual(await page.locator('[data-form="initial-password"] input').evaluateAll(fields=>fields.map(field=>[field.minLength,field.maxLength])),[[15,128],[15,128]]);
  assert.equal(await page.locator('[data-order="'+order.id+'"]').getAttribute('aria-current'),'true');
  assert.match(await page.locator('.portal-hero').textContent(),/Testmarke Wunschmodell/);assert.match(await page.locator('[data-inquiry-summary]').textContent(),/Smart Repair/);
  assert.ok(!(await page.locator('body').textContent()).includes('FOREIGN PRIVATE'));
  assert.equal(await page.locator('.portal-hero.is-inquiry').count(),1);assert.equal(await page.locator('.portal-chatcard [data-act="amend"]').count(),1);
  await page.locator('[data-portal-tab="profil"]').click();
  for(const selector of ['[data-act="amend"]','[data-act="chat"]','[data-act="photo"]']){const box=await page.locator(selector).boundingBox();assert.ok(box&&box.height>=44,'start actions keep usable touch targets');}
  await capture(f,width,'request');

  const whatsapp=page.locator('[data-customer-whatsapp]');assert.equal(await whatsapp.count(),1);
  const href=await whatsapp.getAttribute('href'),wa=new URL(href);assert.equal(wa.origin,'https://api.whatsapp.com');assert.equal(wa.pathname,'/send');assert.equal(wa.searchParams.get('phone'),'4915233540284');
  assert.ok(wa.searchParams.get('text')?.includes(order.wg));assert.ok(!href.includes('setup=')&&!href.includes(customer)&&!href.includes('Lackschaden'),'WhatsApp carries no access token or private inquiry text');
  assert.equal(await whatsapp.getAttribute('target'),'_blank');assert.match(await whatsapp.getAttribute('rel'),/noopener/);assert.match(await whatsapp.getAttribute('rel'),/noreferrer/);
  const attempts=[];let recordAttempt;const attempted=new Promise(resolve=>{recordAttempt=resolve;});
  await f.context.route('https://api.whatsapp.com/**',route=>{attempts.push(route.request().url());recordAttempt();return route.abort('blockedbyclient');});
  const beforeWhatsApp=f.requests.filter(request=>request.method==='POST').length,popupPromise=f.context.waitForEvent('page');
  await whatsapp.click();const popup=await popupPromise;await attempted;await popup.close();
  assert.equal(attempts.length,1);assert.ok(attempts[0]===href);assert.equal(f.requests.filter(request=>request.method==='POST').length,beforeWhatsApp,'opening WhatsApp sends no panel message or inquiry');

  const beforeAgreement=agreement(await getOrder(env,order.id));
  await page.locator('[data-act="amend"]').click();const form=page.locator('[data-form="angaben"]');await form.waitFor();
  assert.ok(await form.locator('[name="wish"]').evaluate(node=>document.activeElement===node),'the existing addition form receives keyboard focus');
  await form.locator('[name="wish"]').fill('TEST · Bitte auch den empfindlichen Dachhimmel ansehen. Noch nichts beauftragen.');
  await form.locator('[type="submit"]').click();await page.locator('.portal-inquiry .portal-requests').waitFor();
  const addition=await env.DB.prepare('SELECT order_id,data,status FROM portal_change_requests').first();assert.equal(addition.order_id,order.id);assert.equal(addition.status,'offen');assert.match(JSON.parse(addition.data).wish,/Dachhimmel/);
  assert.deepEqual(agreement(await getOrder(env,order.id)),beforeAgreement,'an addition never changes agreed services, prices or appointment');

  await page.locator('[data-act="chat"]').click();await page.locator('#portal-chat textarea').waitFor();
  const chooser=page.waitForEvent('filechooser');await page.locator('[data-act="photo"]').click();await (await chooser).setFiles({name:'synthetische-anfrage.png',mimeType:'image/png',buffer:png});
  await page.locator('#portal-chat .chat-pending .chat-chip').waitFor();await page.locator('#portal-chat textarea').fill('TEST · Foto und Rückfrage zu meiner aktuellen Anfrage.');
  const sent=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/message')&&response.request().method()==='POST'&&response.status()===200);
  await page.locator('#portal-chat .chat-send').click();await sent;await page.locator('#portal-chat button.chat-image').waitFor();
  const photo=await env.DB.prepare("SELECT a.order_id,a.mime,a.size,c.message_id FROM chat_attachments c JOIN assets a ON a.id=c.asset_id").first();assert.equal(photo.order_id,order.id);assert.equal(photo.mime,'image/jpeg');assert.ok(photo.size>50&&photo.message_id>0);
  assert.deepEqual(agreement(await getOrder(env,order.id)),beforeAgreement);assert.equal(mails.length,1,'customer additions do not generate another receipt');
  const forbidden=await page.evaluate(async id=>Promise.all(['/api/portal/o/'+id+'/chat-summary','/api/order-media/'+id].map(async path=>(await fetch(path)).status)),foreign.id);assert.deepEqual(forbidden,[403,403]);
  await page.goto(origin+'/kunde#'+foreign.id);await page.locator('.portal-hero').waitFor();assert.ok(!(await page.locator('body').textContent()).includes('FOREIGN PRIVATE'),'a foreign URL cannot select or reveal another customer');

  const credential=await env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(customer).first();
  const next=await intake(f,inquiry(width+10000,{vehicle:'Testmarke Bestandsanfrage',vehicle_model:'Bestandsanfrage'}));assert.equal(mails.length,2);
  const existing=accessURL(mails[1],origin,false),nextTarget='/kunde#'+next.id;assert.equal(existing.searchParams.get('returnTo'),nextTarget);assert.ok(!mails[1].text.includes('#setup='));assert.doesNotMatch(mails[1].text,/^Passwort: /m,'an existing account gets no new password');
  assert.ok((await env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(customer).first()).revision===credential.revision,'a new request never resets an existing password');
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();await page.waitForURL(origin+'/auth/customer');await page.goto(existing.href);
  await page.getByLabel('E-Mail-Adresse',{exact:true}).fill(customer);await page.getByLabel('Passwort',{exact:true}).fill(mailed);await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await page.waitForURL(origin+nextTarget);await page.locator('.portal-hero').waitFor();assert.match(await page.locator('.portal-hero').textContent(),/Testmarke Bestandsanfrage/);await nativeSession(f,customer);
  assert.equal(f.requests.filter(request=>request.path==='/auth/customer/password').length,0,'no password form is needed');assert.deepEqual(f.errors,[]);
});

test('START002 a foreign existing session and manipulated receipt target cannot replace ownership',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:900},identity:null,httpsTransport:true}),{page,env,origin}=f,mails=await configureReceipt(t,f);
  const foreignEmail='foreign@example.invalid',foreign=await f.seedOrder({source:{email:foreignEmail,name:'FOREIGN PRIVATE ACCOUNT',vehicle:'FOREIGN PRIVATE VEHICLE'}});
  const foreignURL=await createCustomerSetupLink(env,foreignEmail,'synthetic-foreign-start',Date.now(),'/kunde#'+foreign.id);
  await choosePassword(f,foreignURL,'/kunde#'+foreign.id,'Synthetic foreign account password only');await nativeSession(f,foreignEmail);
  const prior=await env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(foreignEmail).first();
  // Another person's browser: the foreign session stays valid on the server.
  await f.context.clearCookies();
  const order=await intake(f,inquiry(90390)),url=accessURL(mails[0],origin,false),mailed=mailedPassword(mails[0]);assert.equal(url.searchParams.get('returnTo'),'/kunde#'+order.id);
  url.searchParams.set('returnTo','/kunde#'+foreign.id);
  await loginFromMail(f,url,customer,mailed);await nativeSession(f,customer);assert.ok(!(await page.locator('body').textContent()).includes('FOREIGN PRIVATE'),'a manipulated target never reveals another account');
  assert.ok((await env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(foreignEmail).first()).revision===prior.revision,'the verified new customer never overwrites the previously signed-in account');
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_sessions WHERE email=?').bind(foreignEmail).first()).n,1,'another customer\'s session remains associated with that customer');
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();await page.waitForURL(origin+'/auth/customer');
  await page.goto(origin+'/auth/customer?returnTo='+encodeURIComponent('https://external.example.invalid/'));
  await page.getByLabel('E-Mail-Adresse',{exact:true}).fill(customer);await page.getByLabel('Passwort',{exact:true}).fill(mailed);await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await page.waitForURL(origin+'/kunde');await page.locator('.portal-hero').waitFor();await nativeSession(f,customer);
  assert.deepEqual(f.errors,[],'untrusted return targets never cause an external browser request');
});
