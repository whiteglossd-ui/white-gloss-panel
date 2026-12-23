// Bildergalerie aller Panel-Seiten mit gefüllten Listen. Nur künstliche Daten, nur auf dem Linux-GitHub-Runner.
// Je Seite entstehen ein Bild und der fertige Seitenaufbau (HTML ohne Skripte) unter test-results/galerie/.
// Damit lässt sich die Anordnung auf Handy und Computer beurteilen, ohne echte Kundendaten zu berühren.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {browserFixture,origin,owner,customer} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {portalNotice} from '../server/chat.mjs';

const seiten=['overview','mailbox','inbox','calendar','orders','customers','business','prices','dilution','protocols','care','finance','finance-receipts','documents','services','website','settings','system','notifications'];
const personen=[['+49 151 00000001','491510000001','','Hallo, ist eine Innenreinigung möglich?',1],['Muster Coating Kundenservice','491510000002','x','Hier das Angebot, 50 ml reichen für etwa drei Fahrzeuge.',15],['Erika Muster','491510000003','x','Danke, bis Dienstag.',0],['David Beispiel','491510000004','x','Noch keine Ahnung',0],['+49 151 00000005','491510000005','','Dein Bestätigungscode ist 12345',2]];

async function fuellen(f){
  const {env}=f,jetzt=Date.now(),at=new Date(jetzt).toISOString();
  const namen=[['Erika Muster','VW Golf','FDS-WG 1'],['David Beispiel','BMW 320d Touring','FDS-WG 22'],['Autohaus Beispiel GmbH','Mercedes-Benz S-Klasse','FDS-WG 333']];
  const auftraege=[];
  for(const [name,vehicle,plate] of namen)auftraege.push(await f.seedOrder({source:{name,email:customer,vehicle,plate,packageId:'premium',classId:'suv'}}));
  for(const [name] of namen)await env.DB.prepare('INSERT INTO customers(id,data,search,synthetic,created_at,updated_at) VALUES(?,?,?,0,?,?)').bind(randomUUID(),JSON.stringify({name,email:customer,phone:'+49 151 00000003'}),name.toLowerCase(),at,at).run();
  await portalNotice(env,auftraege[0].id,'Frage aus dem Kundenpanel');
  let n=0;
  for(const [name,phone,profil,text,ungelesen] of personen)for(let i=0;i<Math.max(1,ungelesen);i++){
    const id=randomUUID(),zeit=new Date(jetzt-(++n)*3600000).toISOString();
    await env.DB.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id)
      VALUES(?,?,0,?,?,?,?,'text',?,?,?,'100')`).bind(id,'wamid.'+id,phone,phone,phone,profil?name:'',text,zeit,zeit).run();
  }
  await env.DB.prepare('INSERT INTO mailbox_accounts(id,email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,updated_at) VALUES(1,?,?,?,?,?,?,?,?,?,?,?)').bind(owner,'Test','imap.example.invalid',993,1,'smtp.example.invalid',465,1,owner,'',at).run();
  const mails=[['Erika Muster',customer,'Frage zur Keramikversiegelung und zum Termin','Können wir den Termin auf Mittwoch verschieben?'],['Teilehandel Beispiel','teile@example.invalid','Gewerbenachweis','Bitte senden Sie uns den Nachweis zu.'],['Autohaus Beispiel GmbH','autohaus@example.invalid','Rechnung 2026-1187','Im Anhang finden Sie die Rechnung.'],['David Beispiel','david@example.invalid','Abholung am Freitag','Passt 16 Uhr?']];
  for(const [i,[name,von,betreff,text]] of mails.entries())await ingestMessage(env,Buffer.from([`From: ${name} <${von}>`,`To: ${owner}`,`Subject: ${betreff}`,`Message-ID: <galerie-${i}@example.invalid>`,`Date: ${new Date(jetzt-i*7200000).toUTCString()}`,'Content-Type: text/plain; charset=utf-8','',text].join('\r\n')),{folder:'INBOX',uid:i+1,uidValidity:'galerie'});
  for(const name of ['Versicherung','Automatische PDFs','Verträge'])await env.DB.prepare('INSERT INTO cloud_folders(id,synthetic,parent_id,name,created_at,updated_at) VALUES(?,0,?,?,?,?)').bind(randomUUID(),'root',name,at,at).run();
  return auftraege;
}

for(const viewport of [{width:1440,height:900},{width:390,height:844}])test('Panel-Galerie '+viewport.width,{timeout:240000},async t=>{
  const f=await browserFixture(t,{viewport,colorScheme:'dark',mobile:viewport.width<760}),{page}=f;
  const [auftrag]=await fuellen(f);
  await mkdir('test-results/galerie',{recursive:true});
  const probleme=[];
  const festhalten=async name=>{
    await page.waitForLoadState('networkidle').catch(()=>{});
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    await page.waitForTimeout(400);
    const datei=`test-results/galerie/${viewport.width}_${name}`;
    await page.screenshot({path:datei+'.jpg',type:'jpeg',quality:80,scale:'css',fullPage:true});
    const {html,ueberstand}=await page.evaluate(()=>{
      for(const feld of document.querySelectorAll('input:not([type=file]):not([type=password])')){feld.setAttribute('value',feld.value);feld.toggleAttribute('checked',feld.checked);}
      for(const wahl of document.querySelectorAll('select option'))wahl.toggleAttribute('selected',wahl.selected);
      const kopie=document.documentElement.cloneNode(true);kopie.querySelectorAll('script').forEach(s=>s.remove());
      return {html:'<!doctype html>'+kopie.outerHTML,ueberstand:document.documentElement.scrollWidth-document.documentElement.clientWidth};
    });
    await writeFile(datei+'.html',html);
    if(ueberstand>1)probleme.push(name+' '+ueberstand+' px zu breit');
  };
  for(const seite of seiten){
    await page.goto(origin+'/#'+seite);
    await page.locator('.workspace[data-screen="'+seite+'"]').waitFor({timeout:8000}).catch(()=>{});
    await festhalten(seite);
  }
  await page.goto(origin+'/#whatsapp=491510000002');await page.locator('.wa-chat').waitFor({timeout:8000}).catch(()=>{});await festhalten('gespraech');
  for(const reiter of ['source','price','intake','payment']){
    await page.goto(origin+'/#auftrag='+auftrag.id);await page.locator('#order-tab-'+reiter).click({timeout:8000}).catch(()=>probleme.push('Reiter '+reiter+' fehlt'));await festhalten('auftrag-'+reiter);
  }
  for(const [name,pfad] of [['webseite-preise','/webseite-preise'],['buchhaltung','/buchhaltung'],['vor-ort','/vor-ort']]){await page.goto(origin+pfad);await festhalten(name);}
  assert.deepEqual(probleme,[],'Seiten ohne seitlichen Überstand');
});
