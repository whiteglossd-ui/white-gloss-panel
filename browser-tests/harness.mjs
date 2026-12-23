// Run browser checks only on the genuine Linux GitHub runner. Default tests stay serverless;
// the explicit AUTH002 TLS option uses an isolated loopback transport only inside that CI job.
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright';
import {PanelDatabase,StaticAssets} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';
import {startCiHttpsTransport} from './https-transport.mjs';

export const origin='https://panel.example.invalid',owner='owner@example.invalid',customer='customer@example.invalid';
export async function browserFixture(t,{viewport={width:1280,height:720},identity=owner,colorScheme,browserName='chromium',httpsTransport=false,mobile=false,datenkern=true}={}){
  if(process.platform!=='linux'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_OS!=='Linux')throw Error('Browserregressionen ausschließlich auf dem echten Linux-GitHub-Runner ausführen. Lokal nur veröffentlichte IONOS-Seiten prüfen.');
  if(httpsTransport&&identity!==null)throw Error('HTTPS-Kontoprüfungen müssen ohne vorbereitete Anmeldung beginnen.');
  t.mock.method(globalThis,'fetch',async()=>{throw Error('External provider requests are forbidden in browser fixtures.');});
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:new StaticAssets(resolve('dist/client')),BUCKET:{async put(id,bytes,options){files.set(id,{body:new Uint8Array(bytes),httpMetadata:options?.httpMetadata??{}});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}}};
  const errors=[],requests=[],extraContexts=[];let app,browser,context,page,transport;
  // Register teardown before certificate generation, app initialization or browser launch.
  t.after(async()=>{
    try{if(page&&!page.isClosed()){await mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/'+t.name.replace(/[^a-z0-9_-]/gi,'-')+'.png',fullPage:true});}}
    finally{
      const failures=[];
      for(const cleanup of [...extraContexts.map(created=>()=>created.close()),()=>context?.close(),()=>browser?.close(),()=>transport?.close(),()=>chatNotificationsSettled(),()=>env.DB.close()])try{await cleanup();}catch(error){failures.push(error);}
      if(failures.length)throw new AggregateError(failures,'Synthetische Browserprüfung konnte nicht vollständig geschlossen werden.');
    }
  });
  const dispatch=async request=>{
    const url=new URL(request.url),headers=request.headers;
    // Diagnostics expose only cookie names and booleans, never passwords or tokens.
    let authTransport;
    if(url.pathname==='/auth/customer/password'){
      const pairs=(headers.get('cookie')??'').split(';').map(value=>value.trim()).filter(Boolean),setup=pairs.find(value=>value.startsWith('__Host-wg-setup='))?.slice(16)??'';
      const grant=setup?await env.DB.prepare('SELECT state,grant_expires_at FROM auth_customer_setup_links WHERE setup_hash=?').bind(digest(setup)).first():null;
      authTransport={nativeHttps:httpsTransport,cookieNames:pairs.map(value=>value.split('=')[0]),setupGrantFound:Boolean(grant),setupGrantActive:Boolean(grant&&grant.state==='verified'&&grant.grant_expires_at>Date.now()),verifiedSetupGrantAvailable:Boolean(await env.DB.prepare("SELECT 1 FROM auth_customer_setup_links WHERE state='verified' AND grant_expires_at>? LIMIT 1").bind(Date.now()).first())};
    }
    const response=await app.fetch(request);let authResult;
    if(authTransport){
      // Chromium can discard a response body when the application immediately
      // navigates after password setup. Observe a clone before native delivery;
      // do not rewrite the response or wait for browser assertions before delivery.
      const result=await response.clone().json().catch(()=>null);
      const portalTarget=typeof result?.returnTo==='string'&&/^\/kunde(?:#[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?$/.test(result.returnTo)?result.returnTo:null;
      authResult={status:response.status,returnTo:portalTarget,cookies:response.headers.getSetCookie().map(value=>({name:value.split('=')[0],cleared:/(?:^|;\s*)Max-Age=0(?:;|$)/i.test(value)}))};
    }
    requests.push({path:url.pathname,method:request.method,status:response.status,...(authTransport?{authTransport,authResult}:{})});return response;
  };
  if(httpsTransport){transport=await startCiHttpsTransport(dispatch);env.PANEL_ORIGIN=transport.origin;t.diagnostic('Synthetic loopback HTTPS; runtime self-signed certificate trusted only by this browser fixture.');}
  // Wie im Betrieb: Der Bereich „Webseite & Preise“ ist ohne Eintrag an. Nur `datenkern:false` prüft den Notschalter.
  if(!datenkern)env.PANEL_DATENKERN_ENABLED='false';
  const fixtureOrigin=env.PANEL_ORIGIN;app=await createApplication(env);const raw=randomBytes(32).toString('hex');
  if(identity!==null)await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),identity,Date.now()+3600000,Date.now()).run();
  const engine={chromium,firefox,webkit}[browserName];if(!engine)throw Error('Unbekannte Browser-Engine.');
  browser=await engine.launch({headless:true});
  // Jeder Kontext hat eigenen Speicher (localStorage, Cookies) und dieselbe Anmeldung wie der erste: ein zweites Gerät.
  const openContext=async()=>{const created=await browser.newContext({viewport,serviceWorkers:'block',reducedMotion:'reduce',...(mobile?{isMobile:browserName!=='firefox',hasTouch:true,deviceScaleFactor:3}:{}),...(colorScheme?{colorScheme}:{}),...(httpsTransport?{ignoreHTTPSErrors:true}:{})});
  if(colorScheme)await created.addInitScript(({scheme,panel})=>{if(location.origin===panel&&window===window.top&&!localStorage.getItem('wg-theme'))localStorage.setItem('wg-theme',scheme);},{scheme:colorScheme,panel:fixtureOrigin});
  if(identity!==null)await created.addCookies([{name:'__Host-wg-session',value:raw,url:fixtureOrigin,secure:true,httpOnly:true,sameSite:'Lax'}]);
  await created.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==fixtureOrigin){errors.push('Unexpected external browser request: '+url.origin);await route.abort();return;}
    if(httpsTransport){await route.continue();return;}
    try{
      const headers=new Headers(await request.allHeaders());
      const otherCookies=(headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x&&!x.startsWith('__Host-wg-session='));
      if(identity!==null)headers.set('cookie',[...otherCookies,'__Host-wg-session='+raw].join('; '));
      if(!['GET','HEAD'].includes(request.method()))headers.set('origin',fixtureOrigin);
      // Avoid long-polling against a fixture which has no background process.
      if(url.searchParams.has('wait'))url.searchParams.set('wait','0');
      const response=await dispatch(new Request(url,{method:request.method(),headers,body:request.postDataBuffer()??undefined}));
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    }catch(error){errors.push(String(error));await route.abort().catch(()=>{});}
  });
  return created;};context=await openContext();
  page=await context.newPage();page.on('pageerror',error=>errors.push(String(error)));
  const seedOrder=async(overrides={})=>{
    const id=randomUUID(),at=new Date().toISOString(),line={id:'package',kind:'package',catalogId:'premium',title:'Reinigung & Politur',description:'',amountCents:43625};
    const order={id,wg:'WG-'+id.slice(0,8),synthetic:false,status:'Angenommen',source:{name:'Erika Muster',email:customer,vehicle:'VW Golf',plate:'FDS-WG 1',packageId:'premium',classId:'suv'},assessment:{lines:[line],condition:'',totalCents:43625,pickupCents:0,pricesReviewed:true,services:''},offer:{lines:[line],totalCents:43625,pickupCents:0,services:''},acceptance:{at},appointment:{start:'2035-10-15T07:00:00.000Z',end:'2035-10-15T10:00:00.000Z',duration:180,delivery:'Kunde bringt',location:'Teststraße 1, Horb'},notes:[],payments:[],createdAt:at,updatedAt:at,...overrides};
    await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(order.id,order.wg,order.status,JSON.stringify(order),at,'test','fixture',Number(order.synthetic)).run();return order;
  };
  const openIsolatedPage=async()=>{const created=await openContext();extraContexts.push(created);const next=await created.newPage();next.on('pageerror',error=>errors.push(String(error)));return next;};
  const screenshot=async(name,{fullPage=true}={})=>{await mkdir('test-results',{recursive:true});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:'test-results/'+name+'.png',fullPage});};
  return {env,app,page,context,files,errors,requests,seedOrder,openIsolatedPage,screenshot,origin:fixtureOrigin,transport:httpsTransport?'native-https':'intercepted'};
}

