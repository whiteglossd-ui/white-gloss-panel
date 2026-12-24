// Gemeinsamer Aufbau der Browser-Prüfungen für „Webseite & Preise“: Seite öffnen, tippen, Bilder, Tippflächen, CSP.
// Läuft wie alle Browser-Prüfungen nur im GitHub-Job (browserFixture).
import assert from 'node:assert/strict';
import {browserFixture} from './harness.mjs';
import {createEntry} from '../src/datenkern.mjs';

export const lars={actor:'betreiber',actorKind:'betreiber'};
export const scenarios=[
  {name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark',full:true},
  {name:'1366-dunkel',viewport:{width:1366,height:800},colorScheme:'dark',full:true},
  {name:'390-hell',viewport:{width:390,height:844},mobile:true,colorScheme:'light'},
  {name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}
];

/** Öffnet /webseite-preise in der echten Anwendung (Betreiber). */
export async function openPage(t,scenario){
  const f=await browserFixture(t,{...scenario,datenkern:true}),{page}=f;
  const consoleErrors=[],seen=[];
  page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname.startsWith('/api/datenkern'))seen.push({method:request.method(),path:url.pathname,body:request.postData()??''});
  });
  // CSP-Verstöße meldet der Browser als Ereignis; jede Seite der Prüfung sammelt sie ab dem ersten Byte.
  await page.addInitScript(()=>{window.__csp=[];document.addEventListener('securitypolicyviolation',event=>window.__csp.push(event.violatedDirective+' '+event.blockedURI));});
  // Ein KI-Entwurf und ein aktiver Eintrag, damit Unterschied und Protokoll etwas zeigen. Reine Beispieltexte.
  await createEntry(f.env.DB,{table:'dk_faq',values:{id:'beispiel-ki',question:'Beispiel-Frage aus dem KI-Entwurf (Testdaten)?',answer:'Beispiel-Antwort, nur für den Bildbeleg. Keine Aussage für die Webseite.',shown_on:[]},actor:'ki:mcp:bildbeleg',actorKind:'ki',now:'2026-12-21T02:00:00.000Z'});
  await createEntry(f.env.DB,{table:'dk_faq',values:{id:'beispiel-aktiv',question:'Beispiel-Frage, aktiv (Testdaten)?',answer:'Beispiel-Antwort, nur für den Bildbeleg.',shown_on:[],status:'aktiv'},...lars,now:'2026-12-21T02:05:00.000Z'});
  const idle=async()=>{await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);};
  const load=async()=>{
    const response=await page.goto(f.origin+'/webseite-preise');
    assert.equal(response.status(),200,'Seite lädt über die echte Route');
    await page.locator('#datenkern .dk-ui [data-gate]').filter({hasText:'Mit der Webseite verbunden'}).waitFor();
    await idle();
  };
  await load();
  // Selten gebrauchte Bereiche stehen hinter „Mehr“: wie Lars erst aufklappen, dann antippen.
  const click=async selector=>{
    const target=page.locator('#datenkern '+selector).first();
    if(selector.startsWith('[data-section=')&&!await target.isVisible())await page.locator('#datenkern .dk-mehr').click();
    await target.click();await idle();
  };
  const shot=async(name,options)=>{assert.equal(await page.locator('#datenkern .dk-ui').count(),1,'Bereich ist beim Bild eingehängt');await f.screenshot('datenkern-2e4-'+name,options);};
  const fits=async label=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${label}: kein waagerechtes Scrollen der Seite`);
    for(const box of await page.locator('#datenkern .dk-page-nav a, #datenkern .dk-ui button, #datenkern .dk-ui .dk-field input:not([type="file"]), #datenkern .dk-ui select').evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length).map(node=>{const rect=node.getBoundingClientRect();return {h:rect.height,text:(node.textContent||node.getAttribute('name')||'').trim().slice(0,30)};})))
      assert.ok(box.h>=43.5,`${label}: „${box.text}“ ist mindestens 44 px hoch (gemessen ${box.h})`);
  };
  const clean=async()=>{
    assert.deepEqual(await page.evaluate(()=>window.__csp),[],'keine CSP-Verstöße');
    assert.deepEqual(consoleErrors.filter(text=>/Content Security Policy|Refused to (load|execute|apply|connect)/i.test(text)),[],'keine CSP-Fehler in der Konsole');
    if(consoleErrors.length)t.diagnostic('Weitere Konsolenmeldungen: '+JSON.stringify(consoleErrors.slice(0,5)));
    assert.deepEqual(f.errors,[]);
  };
  return {f,page,idle,load,click,shot,fits,clean,seen};
}
