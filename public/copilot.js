// Copilot (nur Lars). Gespräch, Aufträge, Freigaben, Projekt und Modelle. Jede Prüfung macht der Server.
// Kein Inline-Skript, kein Inline-Stil: Die Seite läuft unter der strengen CSP des Panels.
import {mountChatVoice,voiceButton} from './chat-voice.js';

const $=id=>document.getElementById(id),body=$('cp-body'),status=$('cp-status'),tabs=$('cp-tabs'),dialog=$('cp-dialog'),auswahl=$('cp-projekt'),eingabe=$('cp-eingabe'),nachricht=$('cp-text');
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const zeitForm=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}),zeit=value=>value?zeitForm.format(new Date(value)):'';
const dollar=n=>Number(n).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:n>0&&n<0.01?4:2})+' $';
const BEREICHE=[['gespraech','Gespräch'],['auftraege','Aufträge'],['freigaben','Freigaben'],['projekt','Projekt'],['modelle','Modelle & Kosten']];
const WER={helfer:'Helfer',analyst:'Analyst',recherche:'Recherche',stark:'Starkes Modell',claude:'Claude Code',pruefung:'Prüfer'},ART={werkzeug:'Werkzeug',agent:'Unterchat',pruefung:'Prüfung',modell:'Hauptmodell'},STAND={vorschlag:'Wartet auf dein Starten',laeuft:'Läuft',wartet:'Wartet',fertig:'Fertig',fehler:'Gestoppt',abgelehnt:'Abgelehnt',offen:'Offen'};
let d=null,e=null,ladeNr=0,beschaeftigt=false,geaendert=false,suche='',anhaenge=[],verfolgung=0,chat='';

const KEIN_NETZ='Keine Verbindung zum Panel. Bitte gleich noch einmal versuchen.';
async function api(pfad,daten){
  let antwort;
  try{antwort=await fetch('/api/copilot/'+pfad,{method:daten?'POST':'GET',headers:daten?{'Content-Type':'application/json'}:{},body:daten?JSON.stringify(daten):undefined,cache:'no-store',credentials:'same-origin'});}
  catch{throw Error(KEIN_NETZ);}
  const wert=await antwort.json().catch(()=>({error:'Die Antwort war nicht lesbar. Bitte neu laden.'}));
  if(antwort.status===401){location.assign('/');throw Error('Bitte neu anmelden.');}
  if(!antwort.ok)throw Error(wert.error??'Das hat nicht geklappt.');return wert;
}
function melde(text,art=''){status.textContent=text;status.dataset.art=art;}
const bereich=()=>{const ziel=location.hash.slice(1);return BEREICHE.some(([id])=>id===ziel)?ziel:'gespraech';};
const karte=(titel,inhalt,zahl=null)=>`<section class="dk-card"><div class="card-title"><h3>${esc(titel)}</h3>${zahl===null?'':`<span class="dk-count">${zahl}</span>`}</div>${inhalt}</section>`;
const leer=text=>`<p class="dk-note">${esc(text)}</p>`;
const zeile=(haupt,meta,knoepfe='')=>`<li class="dk-row"><div class="dk-row-main"><strong>${haupt}</strong><span class="dk-meta">${meta}</span></div>${knoepfe?`<div class="dk-row-actions">${knoepfe}</div>`:''}</li>`;
const liste=zeilen=>`<ul class="dk-list">${zeilen.join('')}</ul>`;
const knopf=(text,aktion,daten={},klasse='smallbtn')=>`<button type="button" class="${klasse}" data-aktion="${aktion}"${Object.entries(daten).map(([key,value])=>` data-${key}="${esc(value)}"`).join('')}>${esc(text)}</button>`;
const feld=(name,titel,wert,attribute='')=>`<label class="dk-field"><span>${esc(titel)}</span><input name="${name}" value="${esc(wert)}" ${attribute}></label>`;
const textfeld=(name,titel,wert,max,zeilen=5,attribute='')=>`<label class="dk-field"><span>${esc(titel)}</span><textarea name="${name}" rows="${zeilen}" maxlength="${max}" ${attribute}>${esc(wert)}</textarea></label>`;
const wahl=(name,titel,werte,wert)=>`<label class="dk-field"><span>${esc(titel)}</span><select name="${name}">${werte.map(([id,text])=>`<option value="${esc(id)}"${id===wert?' selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
const link=(url,text)=>/^https:\/\/(?:github\.com|claude\.ai)\//.test(url??'')?`<a class="smallbtn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`:'';
const betrag='type="number" min="0" max="1000" step="0.01" inputmode="decimal" required';

/** Rückfrage vor jedem Schritt mit Wirkung. Der Fokus startet auf „Abbrechen“. */
function frage(titel,inhalt,ja,felder=''){
  return new Promise(resolve=>{
    dialog.innerHTML=`<form method="dialog"><h3 id="cp-dialog-titel">${esc(titel)}</h3>${inhalt}${felder}<div class="actions"><button type="submit" class="smallbtn" value="nein" formnovalidate autofocus>Abbrechen</button><button type="submit" class="primary" value="ja">${esc(ja)}</button></div></form>`;
    dialog.onclose=()=>{const daten=Object.fromEntries(new FormData(dialog.querySelector('form')));dialog.onclose=null;resolve(dialog.returnValue==='ja'?daten:null);};
    // Ohne Netz bleibt die Eingabe offen, sonst wäre der getippte Text weg.
    const form=dialog.querySelector('form');
    form.onsubmit=event=>{if(event.submitter?.value==='ja'&&navigator.onLine===false){event.preventDefault();const hinweis=form.querySelector('[role=alert]')??form.querySelector('.actions').insertAdjacentElement('beforebegin',document.createElement('p'));hinweis.setAttribute('role','alert');hinweis.className='dk-note';hinweis.textContent=KEIN_NETZ;}};
    dialog.returnValue='';dialog.showModal();
  });
}

// ---------- Seiten ----------
const freigabeKarte=f=>karte(f.titel,`<p class="kz-text">${esc(f.text)}</p><div class="actions">${knopf(f.art==='starten'?'Starten':'Veröffentlichen','freigabe',{id:f.id,ja:1,art:f.art},'primary')}${knopf('Ablehnen','freigabe',{id:f.id,art:f.art})}</div>`);
const geprueft=p=>!p?'':p.ok===true?'geprüft von '+p.modell:p.ok===false?(p.nachgebessert?'nach Prüfung überarbeitet':'Prüfung nicht bestanden'):'ungeprüft';
/** Videos kommen als Standbilder an, angezeigt wird die Datei mit ihrer Anzahl. */
const anhangText=namen=>{const zahl=new Map();for(const n of namen){const basis=n.replace(/ Bild \d+$/,'');zahl.set(basis,(zahl.get(basis)??0)+1);}return [...zahl].map(([n,z])=>z>1?n+' ('+z+' Bilder)':n).join(', ');};
const fuss=v=>[zeit(v.zeit),v.daten.modell,v.daten.dollar?dollar(v.daten.dollar):'',geprueft(v.daten.pruefung),v.daten.anhaenge?'Anhang: '+anhangText(v.daten.anhaenge):'',v.daten.ohneKi?'ohne KI, kostenlos':''].filter(Boolean).join(' · ');
const schrittZeile=s=>`<li data-status="${esc(s.status)}"><strong>${esc(ART[s.art]??'Schritt')}: ${esc(s.titel)}</strong><span class="dk-meta">${esc([s.modell,s.status==='laeuft'?'läuft':s.status==='fehler'?'gescheitert':'fertig',s.dollar?dollar(s.dollar):''].filter(Boolean).join(' · '))}</span>${s.ergebnis?`<p>${esc(s.ergebnis)}</p>`:''}</li>`;
const schritteHtml=liste=>liste?.length?`<details class="cp-unterchats"><summary>Unterchats und Werkzeuge (${liste.length})</summary><ol>${liste.map(schrittZeile).join('')}</ol></details>`:'';
const vorleseKnopf=v=>v.wer==='copilot'&&'speechSynthesis' in window?knopf('Vorlesen','vorlesen',{id:v.id},'cp-vorlesen'):'';
const nachrichtHtml=v=>`<li class="cp-nachricht" data-wer="${v.wer}"${v.daten.fehler?' data-fehler':''}><p>${esc(v.text)}</p>${schritteHtml(v.daten.schritte)}<span class="dk-meta">${esc(fuss(v))}</span>${vorleseKnopf(v)}</li>`;
function gespraechHtml(){
  const vorschlaege=d.gedaechtnis.filter(g=>g.status==='offen').length,abgebrochen=d.lauf?.status==='abgebrochen'&&d.verlauf.at(-1)?.wer==='lars';
  const chats=`<nav class="cp-chats" aria-label="Chats">${[{id:'',titel:'Hauptchat'},...d.unterchats].map(c=>`<button type="button" class="smallbtn" data-aktion="chat" data-chat="${esc(c.id)}"${c.id===d.chat?' aria-current="page"':''}>${esc(c.titel)}</button>`).join('')}${knopf('+ Unterchat','unterchat-neu')}</nav>
  ${d.chat?`<div class="actions cp-unterchat-aktionen">${knopf('Ergebnis in den Hauptchat','unterchat-uebergeben')}${knopf('Unterchat schließen','unterchat-schliessen')}</div>`:''}`;
  return `${chats}${d.verlauf.length?`<ol class="cp-verlauf">${d.verlauf.map(nachrichtHtml).join('')}</ol>`:leer(d.chat?'Neuer Unterchat. Schreib, was hier erledigt werden soll.':'Schreib oder sprich, was du brauchst. Ich plane, verteile die Arbeit und frage dich vor jedem Start.')}
  ${d.freigaben.map(freigabeKarte).join('')}
  ${abgebrochen?'<p class="dk-note">Die letzte Antwort wurde durch einen Neustart abgebrochen. Bitte noch einmal senden.</p>':''}
  ${vorschlaege?`<p class="dk-note"><a href="#projekt">${vorschlaege===1?'1 Merk-Vorschlag wartet':vorschlaege+' Merk-Vorschläge warten'} auf dein Ja</a></p>`:''}
  <div class="cp-schnell">${knopf('Was ist offen?','schnell',{text:'Was ist offen?'})}${d.projekt.werkzeuge.includes('webseite_pruefen')?knopf('Webseite prüfen','schnell',{text:'Webseite prüfen'}):''}${d.projekt.werkzeuge.includes('claude')?knopf('Claude Auftrag geben','claude'):''}${knopf('Kosten zeigen','schnell',{text:'Kosten zeigen'})}${knopf('Vorlage nehmen','vorlage')}</div>`;
}
const standText=a=>a.status==='abgelehnt'&&a.hinweis.startsWith('Von dir beendet')?'Beendet':STAND[a.status];
function auftragHtml(a){
  const schritte=a.schritte.map(s=>`<li><strong>${esc(WER[s.wer]??s.wer)}:</strong> ${esc(s.titel)} (${esc(STAND[s.status]??s.status)})${s.ergebnis?`<details><summary>Ergebnis</summary><p>${esc(s.ergebnis)}</p></details>`:''}${s.sitzung?`<p>${link(s.sitzung,'Claude-Sitzung öffnen')}</p>`:''}</li>`).join('');
  const aktiv=['laeuft','wartet','fehler'].includes(a.status)&&!d.freigaben.some(f=>f.auftrag===a.id);
  return karte(a.kennung+' · '+a.titel,`<p><strong>${esc(standText(a))}</strong>${a.hinweis?': '+esc(a.hinweis):''}</p><ol class="cp-schritte">${schritte}</ol><div class="actions">${a.pr?link(a.pr.url,'Pull Request ansehen'):''}${aktiv?knopf(a.status==='fehler'?'Noch einmal versuchen':'Weiter','weiter',{id:a.id})+knopf('Ohne n8n weiter','weiter',{id:a.id,direkt:1})+knopf('Beenden','beenden',{id:a.id}):''}</div><p class="dk-meta">Zuletzt ${esc(zeit(a.geaendert))}</p>`);
}
const auftraegeHtml=()=>`<div class="actions">${knopf('Neu laden','neu')}${d.projekt.werkzeuge.includes('claude')?knopf('Claude Auftrag geben','claude'):''}</div>${d.auftraege.length?d.auftraege.map(auftragHtml).join(''):leer('Noch kein Auftrag in diesem Projekt.')}`;
const freigabenHtml=()=>d.freigaben.length?d.freigaben.map(freigabeKarte).join(''):leer('Keine Freigabe offen.');
const projektFelder=p=>`<div class="dk-fields">${feld('name','Name',p.name,'maxlength="60" required')}${feld('beschreibung','Worum geht es','beschreibung' in p?p.beschreibung:'','maxlength="200"')}${textfeld('repos','GitHub-Repositories (je Zeile besitzer/name)',(p.repos??[]).join('\n'),1200,3)}${feld('budget','KI-Budget im Monat ($)',(p.budgetCent??500)/100,betrag)}</div>`;
const werkzeugFelder=an=>`<fieldset class="cp-haken"><legend>Erlaubte Werkzeuge</legend>${Object.entries(d.werkzeuge).map(([id,text])=>`<label><input type="checkbox" name="werkzeug" value="${id}"${an.includes(id)?' checked':''}> ${esc(text)}</label>`).join('')}</fieldset>`;
const gedaechtnisZeile=g=>zeile(esc(g.text),esc([d.arten[g.art]??'Projekt',g.status==='offen'?'Vorschlag des Copiloten, gilt noch nicht':'Gilt',zeit(g.zeit)].join(' · ')),(g.status==='offen'?knopf('Merken','gedaechtnis',{id:g.id,status:'gilt'}):'')+knopf('Entfernen','gedaechtnis',{id:g.id,status:'entfernt'}));
const einfach=t=>String(t).toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss');
function gedaechtnisTreffer(){
  const woerter=einfach(suche).split(/\s+/).filter(Boolean),gefunden=d.gedaechtnis.filter(g=>woerter.every(w=>einfach(g.text+' '+(d.arten[g.art]??'')).includes(w)));
  return gefunden.length?liste(gefunden.slice(0,40).map(gedaechtnisZeile))+(gefunden.length>40?leer('Weitere Einträge findest du über die Suche.'):''):leer(suche?'Nichts gefunden.':'Noch nichts gemerkt.');
}
const gedaechtnisHtml=()=>`<label class="dk-field"><span>Suchen</span><input type="search" id="cp-suche" value="${esc(suche)}" placeholder="z. B. Keramik, Preise, Stil" autocomplete="off"></label><div id="cp-treffer">${gedaechtnisTreffer()}</div><form class="dk-form" id="cp-merken">${wahl('art','Art',Object.entries(d.arten),'vorliebe')}${feld('text','Neuer Merksatz','','maxlength="400" required')}<div class="actions"><button type="submit" class="smallbtn">Merken</button></div></form>`;
function projektHtml(){
  const p=d.projekt;
  return `${karte('Projekt',`<form class="dk-form" id="cp-projektform">${projektFelder(p)}${textfeld('regeln','Regeln für dieses Projekt',p.regeln,4000,7)}${werkzeugFelder(p.werkzeuge)}<div class="actions"><button type="submit" class="primary">Speichern</button>${d.projekte.filter(x=>x.status==='aktiv').length>1?knopf('Ins Archiv','archiv'):''}</div></form>`)}
  ${karte('Gedächtnis',gedaechtnisHtml(),d.gedaechtnis.length)}
  ${karte('Eigene Vorlagen',(d.vorlagen.some(v=>v.eigen)?liste(d.vorlagen.filter(v=>v.eigen).map(v=>zeile(esc(v.titel),esc(v.text.slice(0,120)),knopf('Entfernen','vorlage-weg',{id:v.id})))):leer('Noch keine eigene Vorlage.'))+`<div class="actions">${knopf('Vorlage anlegen','vorlage-neu')}</div>`)}
  ${p.werkzeuge.includes('claude')?karte('Claude Code',`<form class="dk-form" id="cp-claude"><p class="dk-note">${p.claudeBereit?'Verbunden. Der Schlüssel ist gespeichert und wird nie angezeigt.':'Noch nicht verbunden. Lege auf claude.ai/code/routines eine Aufgabe mit API-Auslöser an und trage hier beides ein.'}</p>${feld('adresse','Adresse der Aufgabe',p.claudeAdresse,'type="url" inputmode="url" autocomplete="off" required')}${feld('token','Schlüssel'+(p.claudeBereit?' (leer lassen = behalten)':''),'','type="password" autocomplete="new-password" maxlength="400"')}<div class="actions"><button type="submit" class="smallbtn">Speichern</button>${p.claudeBereit?knopf('Trennen','claude-weg'):''}</div></form>`):''}
  ${karte('Weitere Projekte',`<div class="actions">${knopf('Neues Projekt anlegen','projekt-neu')}</div>${d.projekte.some(x=>x.status==='archiv')?leer('Im Archiv: '+d.projekte.filter(x=>x.status==='archiv').map(x=>x.name).join(', ')):''}`)}`;
}
/** Der kurze Weg und sein letzter Test. Der Test läuft auf dem Server, hier steht nur das Ergebnis. */
function wegHtml({bereit,grund,test}){
  const ergebnis=!test?'Noch nicht getestet.':zeit(test.zeit)+' Uhr: '+(test.ok?test.modell+' hat geantwortet'+(test.weg==='router'?' (über den eigenen Router)':'')+', '+test.sekunden.toLocaleString('de-DE')+' s, '+dollar(test.dollar):test.fehler);
  return liste([zeile('Panel, n8n, OpenRouter'+(bereit?' · bereit':' · aus'),esc(bereit?'Der Schlüssel liegt in n8n. Jede Anfrage ist unterschrieben, Kundendaten gehen diesen Weg nie.':grund)),zeile('Letzter Test',esc(ergebnis),knopf('Verbindung testen','test'))]);
}
function modelleHtml(){
  const k=d.kosten,namen=new Map(e.modelle.map(m=>[m.id,m.name])),fehlt=!e.weg.bereit&&e.anbieter.every(a=>!a.hinterlegt);
  const anbieterZeile=a=>a.ueberN8n?zeile(esc(a.name)+' · Zugang über n8n',esc(a.hinweis+' Du brauchst hier keinen zweiten Schlüssel.'),a.hinterlegt?knopf('Eigenen Schlüssel entfernen','anbieter-weg',{id:a.id}):''):zeile(esc(a.name)+(a.hinterlegt?' · Schlüssel gespeichert':' · kein Schlüssel'),esc(a.hinweis),knopf(a.hinterlegt?'Schlüssel ändern':'Schlüssel eintragen','anbieter',{id:a.id})+(a.hinterlegt?knopf('Entfernen','anbieter-weg',{id:a.id}):''));
  return `${karte('Verbindung',wegHtml(e.weg))}
  ${karte('Kosten im Projekt',`<dl class="kz-facts"><div><dt>Diesen Monat</dt><dd>${dollar(k.dollar)} von ${dollar(k.budgetDollar)}${k.warnung?' (über 80 %)':''}</dd></div><div><dt>Eigener Router (Ersatz)</dt><dd>${e.laeuft?'Läuft':'Nicht erreichbar'}</dd></div></dl>${k.zeilen.length?liste(k.zeilen.map(z=>zeile(esc(z.rolle),esc((namen.get(z.modell)??z.modell)+' · '+z.aufrufe+(z.aufrufe===1?' Aufruf · ':' Aufrufe · ')+dollar(z.dollar)+(z.fehler?' · '+z.fehler+' Fehler':''))))):''}`)}
  ${karte('Anbieter',(fehlt?leer('Ohne Schlüssel antwortet keine KI. Die festen Knöpfe gehen trotzdem.'):'')+liste(e.anbieter.map(anbieterZeile)))}
  ${karte('Wer macht was',liste(e.rollen.map(r=>zeile(esc(r.name)+(r.bereit?'':' · noch nicht bereit'),esc(r.hinweis+' '+r.modelle.map((id,i)=>(i?'Reserve: ':'Modell: ')+(namen.get(id)??id)).join(', ')),knopf('Modell wechseln','rolle',{id:r.id}))))+`<div class="actions">${knopf('Modell hinzufügen','modell-neu')}${e.eigeneRollen?knopf('Empfohlene Modelle übernehmen','rollen-standard'):''}</div>`)}
  ${karte('Kunden-KI auf der Webseite',liste([zeile(e.kundenWeg.an?'EUrouter (EU)':'Google Gemini wie bisher',e.kundenWeg.an?'Fragen und Fotos gehen nur an Anbieter in der EU. Fällt der Weg aus, antwortet die Webseite ohne KI.':e.kundenWeg.bereit?'Der EU-Weg ist bereit. Umstellen erst nach Vertrag und Datenschutztext.':'Für den EU-Weg fehlt der Schlüssel von EUrouter.',e.kundenWeg.an?knopf('Zurück auf Google','kundenweg-aus'):e.kundenWeg.bereit?knopf('Auf EU umstellen','kundenweg-an'):'')]))}
  ${karte('Anweisung an den Koordinator',`<form class="dk-form" id="cp-anweisung">${textfeld('text','Gilt für alle Projekte',e.anweisung,2000,5)}<div class="actions"><button type="submit" class="smallbtn">Speichern</button></div></form>`)}
  ${karte('Grenzen je Bereich',`<form class="dk-form" id="cp-grenzen"><p class="dk-note">Das Panel stoppt jeden Bereich beim Betrag, zusätzlich zum Projektbudget. „Je Aufgabe“ gilt für eine Nachricht mit allen Unterchats.</p><div class="dk-fields">${feld('aufgabe','Je Aufgabe ($)',e.aufgabeCent/100,'type="number" min="0.01" max="100" step="0.01" inputmode="decimal" required')}${e.grenzen.map(g=>feld(g.id,g.name+' ($ im Monat)',g.cent/100,betrag)).join('')}</div><div class="actions"><button type="submit" class="smallbtn">Speichern</button>${knopf('Router-Schlüssel erneuern','schluessel')}</div></form>`)}`;
}
const SEITE={gespraech:gespraechHtml,auftraege:auftraegeHtml,freigaben:freigabenHtml,projekt:projektHtml,modelle:modelleHtml};

function zeichne(){
  const b=bereich();geaendert=false;
  const thema=d.unterchats.find(c=>c.id===d.chat)?.titel;
  $('cp-ziel').textContent=(thema?'Nachricht im Unterchat „'+thema+'“':'Deine Nachricht')+' (bitte keine Kundennamen)';
  tabs.innerHTML=BEREICHE.map(([id,name])=>`<a href="#${id}"${id===b?' aria-current="page"':''}>${name}${id==='freigaben'&&d.freigaben.length?' ('+d.freigaben.length+')':''}</a>`).join('');
  auswahl.innerHTML=d.projekte.filter(p=>p.status==='aktiv').map(p=>`<option value="${esc(p.id)}"${p.id===d.projekt.id?' selected':''}>${esc(p.name)}</option>`).join('');
  body.innerHTML=SEITE[b]();eingabe.hidden=b!=='gespraech';
  if(b==='gespraech')nachUnten();
}
// Die Eingabe klebt unten. Am Seitenende verdeckt sie nichts.
const nachUnten=()=>window.scrollTo(0,document.documentElement.scrollHeight);
const istUnten=()=>window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-120;
/** Welche KI gerade arbeitet: die letzten Schritte des laufenden Laufs. */
function zeigeLauf(lauf){
  const box=$('cp-lauf'),unten=istUnten();box.hidden=!lauf;if(!lauf){box.replaceChildren();return;}
  const zeilen=lauf.schritte.slice(-4).map(s=>`<span data-status="${esc(s.status)}">${s.status==='laeuft'?'● ':s.status==='fehler'?'✕ ':'✓ '}${esc(ART[s.art]??'Schritt')}: ${esc(s.titel)}${s.modell?' · '+esc(s.modell):''}${s.dollar?' · '+dollar(s.dollar):''}</span>`).join('');
  box.innerHTML=`<strong>Copilot arbeitet · ${lauf.schritte.length} Schritt${lauf.schritte.length===1?'':'e'} · bisher ${dollar(lauf.dollar)}</strong>${zeilen}`;
  if(unten)nachUnten();
}
const warte=ms=>new Promise(r=>setTimeout(r,ms));
/** Beendet die laufende Abfrage und blendet die Anzeige aus. */
const stoppeVerfolgung=()=>{verfolgung++;zeigeLauf(null);};
/** Fragt den Lauf ab, bis er fertig ist, und lädt dann den Verlauf. Es läuft immer nur die neueste Abfrage. */
async function verfolge(projekt,solange=()=>false){
  const nr=++verfolgung;let fehler=0;
  for(;;){
    await warte(1200);if(nr!==verfolgung)return;if(d?.projekt.id!==projekt)break;
    try{const r=await api('lauf?projekt='+encodeURIComponent(projekt));if(nr!==verfolgung)return;fehler=0;zeigeLauf(r.arbeitet?r.lauf:null);if(!r.arbeitet&&!solange())break;}
    catch{if(++fehler>8)break;}
  }
  zeigeLauf(null);if(d?.projekt.id===projekt&&!solange())await lade(' ');
}
const merkeProjekt=id=>{try{localStorage.setItem('wg-copilot-projekt',id);}catch{/* privat */}};
const gemerkt=()=>{try{return localStorage.getItem('wg-copilot-projekt')??'';}catch{return '';}};
async function lade(meldung='',projekt=d?.projekt.id??gemerkt()){
  const nr=++ladeNr;if(!meldung)melde('Wird geladen …');
  try{
    const neu=await api('stand?projekt='+encodeURIComponent(projekt)+(chat?'&chat='+encodeURIComponent(chat):'')),stand=bereich()==='modelle'?await api('einstellungen'):e;if(nr!==ladeNr)return;d=neu;e=stand;chat=d.chat;merkeProjekt(d.projekt.id);zeichne();melde(meldung);
    if(d.arbeitet){melde('Copilot arbeitet …');zeigeLauf(d.lauf);verfolge(d.projekt.id);}
  }catch(error){
    if(nr!==ladeNr)return;
    // Was schon da ist, bleibt stehen, auch das Eingabefeld mit deinem Text.
    if(d&&(e||bereich()!=='modelle')){zeichne();melde(error.message,'fehler');return;}
    eingabe.hidden=true;body.innerHTML=`<div class="actions">${knopf('Neu laden','neu')}</div>`;melde(error.message,'fehler');}
}
/** Stand übernehmen, den der Server nach einer Änderung zurückgibt. */
const uebernimm=(neu,text)=>{ladeNr++;d=neu;chat=d.chat;merkeProjekt(d.projekt.id);zeichne();melde(text);};
const uebernimmE=(neu,text)=>{ladeNr++;e=neu;zeichne();melde(text);};
// ---------- Anhänge ----------
const BILD_PLATZ=250_000,VIDEO_BILDER=4;
const istBild=f=>f.type.startsWith('image/'),istVideo=f=>f.type.startsWith('video/');
const base64=datei=>new Promise((ja,nein)=>{const r=new window.FileReader();r.onload=()=>ja(String(r.result).split(',')[1]??'');r.onerror=()=>nein(Error('„'+datei.name+'“ lässt sich nicht lesen.'));r.readAsDataURL(datei);});
/** Verkleinert auf JPEG, ohne EXIF und Standort, bis das Bild in seinen Platz passt. */
function alsJpeg(quelle,breite,hoehe,platz){
  let kante=1280,guete=0.8;
  for(let versuch=0;versuch<10;versuch++){
    const f=Math.min(1,kante/Math.max(breite,hoehe)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(breite*f));c.height=Math.max(1,Math.round(hoehe*f));
    c.getContext('2d').drawImage(quelle,0,0,c.width,c.height);const daten=c.toDataURL('image/jpeg',guete).split(',')[1];
    if(daten.length<=platz)return daten;kante*=0.8;guete=Math.max(0.45,guete-0.07);
  }
  throw Error('Ein Bild ist zu groß. Bitte einzeln senden.');
}
const ereignis=(ziel,name,ms=15000)=>new Promise((ja,nein)=>{const uhr=setTimeout(()=>nein(Error('Das Video lässt sich nicht lesen.')),ms);ziel.addEventListener(name,()=>{clearTimeout(uhr);ja();},{once:true});ziel.addEventListener('error',()=>{clearTimeout(uhr);nein(Error('Dieses Videoformat kann dein Gerät nicht lesen.'));},{once:true});});
async function standbilder(datei,platz){
  const video=document.createElement('video'),adresse=URL.createObjectURL(datei);video.muted=true;video.playsInline=true;video.preload='auto';
  try{
    const geladen=ereignis(video,'loadeddata');video.src=adresse;video.load();video.play().then(()=>video.pause()).catch(()=>{});await geladen;
    const dauer=Number.isFinite(video.duration)&&video.duration>0?video.duration:1,bilder=[];
    for(let i=0;i<VIDEO_BILDER;i++){const gesprungen=ereignis(video,'seeked');video.currentTime=Math.min(Math.max(0,dauer-0.05),dauer*(i+0.5)/VIDEO_BILDER);await gesprungen;bilder.push({name:datei.name+' Bild '+(i+1),daten:alsJpeg(video,video.videoWidth,video.videoHeight,platz)});}
    return bilder;
  }finally{URL.revokeObjectURL(adresse);video.removeAttribute('src');video.load();}
}
async function packeAnhaenge(dateien){
  const bilder=dateien.filter(istBild).length+dateien.filter(istVideo).length*VIDEO_BILDER,anzahl=bilder+dateien.filter(f=>!istBild(f)&&!istVideo(f)).length;
  if(anzahl>8)throw Error('Höchstens 8 Teile auf einmal (ein Video zählt 4).');
  const platz=Math.floor(BILD_PLATZ/Math.max(1,bilder)),out=[];
  for(const datei of dateien){
    if(istVideo(datei))out.push(...await standbilder(datei,platz));
    else if(istBild(datei)){const bild=await createImageBitmap(datei).catch(()=>{throw Error('„'+datei.name+'“ kann dein Gerät nicht öffnen. Bitte als JPG senden.');});try{out.push({name:datei.name,daten:alsJpeg(bild,bild.width,bild.height,platz)});}finally{bild.close();}}
    else{if(datei.size>6*1024*1024)throw Error('„'+datei.name+'“ ist größer als 6 MB.');out.push({name:datei.name,daten:await base64(datei)});}
  }
  return out;
}
function zeichneAnhaenge(){
  const box=$('cp-anhaenge');box.hidden=!anhaenge.length;
  box.innerHTML=anhaenge.map((f,i)=>`<li><span>${esc(f.name)}${istVideo(f)?' (4 Standbilder, ohne Ton)':''}</span><button type="button" class="smallbtn" data-anhang-weg="${i}" aria-label="${esc(f.name)} entfernen">✕</button></li>`).join('');
}
function leere(){nachricht.value='';anhaenge=[];$('cp-datei').value='';zeichneAnhaenge();nachricht.focus();}

// ---------- Senden ----------
async function sprich(text,dateien=[]){
  if(beschaeftigt)return;const projekt=d.projekt.id;
  if(dateien.length&&!await frage('Anhang an die KI senden?','<p>Nur ohne Kunden: keine Gesichter, Kennzeichen, Namen oder Kundendokumente. Text wird gefiltert, Bilder nicht.</p>','Ja, senden'))return;
  beschaeftigt=true;const senden=$('cp-senden'),gesendetIn=chat;senden.disabled=true;let laeuftNoch=true;
  try{
    melde(dateien.length?'Anhang wird vorbereitet …':'Copilot arbeitet …');const paket=dateien.length?await packeAnhaenge(dateien):undefined;
    d.verlauf.push({id:'neu',wer:'lars',text,daten:dateien.length?{anhaenge:dateien.map(f=>f.name)}:{},zeit:new Date().toISOString()});zeichne();melde('Copilot arbeitet …');
    verfolge(projekt,()=>laeuftNoch);
    const neu=await api('sprechen',{projekt,text,...(chat?{chat}:{}),...(paket?{anhaenge:paket}:{})});laeuftNoch=false;
    if(d.projekt.id!==projekt)return;
    stoppeVerfolgung();nachricht.value='';anhaenge=[];$('cp-datei').value='';zeichneAnhaenge();
    // Wer inzwischen den Chat gewechselt hat, bleibt dort. Die Antwort steht im anderen Verlauf.
    if(chat!==gesendetIn){if(neu.arbeitet){zeigeLauf(neu.lauf);verfolge(projekt);}else melde(' ');return;}
    uebernimm(neu,neu.arbeitet?'Copilot arbeitet noch …':'');
    if(neu.arbeitet){zeigeLauf(neu.lauf);verfolge(projekt);}
  }
  catch(error){
    // Nicht Gesendetes steht nicht im Verlauf. Der Text bleibt im Feld.
    laeuftNoch=false;stoppeVerfolgung();if(d.projekt.id===projekt)d.verlauf=d.verlauf.filter(v=>v.id!=='neu');await lade();melde(error.message,'fehler');status.scrollIntoView({block:'center'});
  }finally{laeuftNoch=false;beschaeftigt=false;senden.disabled=false;}
}
const cent=wert=>Math.round(Number(wert)*100);
const projektDaten=form=>{const f=new FormData(form);return {name:f.get('name'),beschreibung:f.get('beschreibung'),repos:f.get('repos'),regeln:f.get('regeln')??'',werkzeuge:f.getAll('werkzeug'),budgetCent:cent(f.get('budget'))};};

const AKTION={
  neu:()=>lade(),
  async chat(el){chat=el.dataset.chat??'';await lade(' ');nachUnten();},
  async 'unterchat-neu'(){
    const daten=await frage('Neuer Unterchat','<p>Eigenes Gespräch zu einem Thema. Das Gedächtnis des Projekts gilt auch hier.</p>','Anlegen',feld('titel','Thema','','required maxlength="60"')+textfeld('text','Erste Aufgabe (optional)','',4000,3));if(!daten)return;
    const projekt=d.projekt.id;let laeuftNoch=Boolean(daten.text.trim());if(laeuftNoch){melde('Copilot arbeitet …');verfolge(projekt,()=>laeuftNoch);}
    try{
      const neu=await api('unterchat/anlegen',{projekt,titel:daten.titel,text:daten.text});laeuftNoch=false;stoppeVerfolgung();uebernimm(neu,neu.arbeitet?'Copilot arbeitet noch …':'Unterchat angelegt.');
      if(neu.arbeitet){zeigeLauf(neu.lauf);verfolge(projekt);}
    }catch(error){laeuftNoch=false;stoppeVerfolgung();throw error;}
  },
  async 'unterchat-uebergeben'(){uebernimm(await api('unterchat/uebergeben',{projekt:d.projekt.id,chat:d.chat}),'Das Ergebnis steht jetzt im Hauptchat.');},
  async 'unterchat-schliessen'(){if(await frage('Unterchat schließen?','<p>Er verschwindet aus der Liste. Der Verlauf bleibt gespeichert.</p>','Schließen'))uebernimm(await api('unterchat/schliessen',{projekt:d.projekt.id,chat:d.chat}),'Unterchat geschlossen.');},
  vorlesen(el){
    const sprache=window.speechSynthesis,v=d.verlauf.find(x=>String(x.id)===el.dataset.id),liest=el.dataset.liest==='1';sprache.cancel();
    body.querySelectorAll('[data-liest]').forEach(k=>{k.textContent='Vorlesen';delete k.dataset.liest;});if(liest||!v)return;
    const text=new window.SpeechSynthesisUtterance(v.text);text.lang='de-DE';text.onend=text.onerror=()=>{el.textContent='Vorlesen';delete el.dataset.liest;};el.textContent='Stopp';el.dataset.liest='1';sprache.speak(text);
  },
  async 'rollen-standard'(){if(await frage('Empfohlene Modelle übernehmen?','<p>Deine eigene Modellwahl wird durch die empfohlene Aufteilung ersetzt. Du kannst jede Rolle danach wieder ändern.</p>','Übernehmen'))uebernimmE(await api('rollen/standard',{}),'Übernommen.');},
  schnell:el=>sprich(el.dataset.text),
  async freigabe(el){
    const ja=Boolean(el.dataset.ja),live=el.dataset.art==='veroeffentlichen';
    if(!await frage(ja?live?'Jetzt veröffentlichen?':'Auftrag starten?':'Ablehnen?',`<p>${ja?live?'Der geprüfte Stand wird zusammengeführt und geht danach live.':'Der Auftrag läuft los. Vor dem Veröffentlichen wirst du noch einmal gefragt.':'Es passiert nichts weiter.'}</p>`,ja?live?'Veröffentlichen':'Starten':'Ablehnen'))return;
    melde('Wird übergeben …');uebernimm(await api('freigabe',{id:el.dataset.id,ja}),ja?'Freigegeben.':'Abgelehnt.');
  },
  async weiter(el){melde('Nächster Schritt läuft …');uebernimm(await api('auftrag/weiter',{id:el.dataset.id,ohneN8n:Boolean(el.dataset.direkt)}),'Schritt ausgeführt. Der Stand steht beim Auftrag.');},
  async beenden(el){if(await frage('Auftrag beenden?','<p>Er läuft nicht weiter. Was Claude schon auf GitHub abgelegt hat, bleibt dort liegen.</p>','Beenden'))uebernimm(await api('auftrag/beenden',{id:el.dataset.id}),'Beendet.');},
  async claude(){
    if(!d.projekt.repos.length)throw Error('Bitte zuerst unter „Projekt“ ein Repository eintragen.');
    const daten=await frage('Claude Auftrag geben','<p>Claude ändert den Code, testet und öffnet einen Pull Request. Live geht nur, was du freigibst.</p>','Vorbereiten',wahl('repo','Repository',d.projekt.repos.map(r=>[r,r]),d.projekt.repos[0])+feld('titel','Kurzer Titel','','maxlength="120" required')+textfeld('text','Was soll Claude tun?','',4000,6,'required'));
    if(daten)uebernimm(await api('auftrag/claude',{projekt:d.projekt.id,...daten}),'Vorbereitet. Bitte noch starten.');
  },
  async vorlage(){const daten=await frage('Vorlage nehmen','','Einsetzen',wahl('id','Vorlage',d.vorlagen.map(v=>[v.id,v.titel]),''));if(!daten)return;nachricht.value=d.vorlagen.find(v=>v.id===daten.id)?.text??'';nachricht.focus();},
  async 'vorlage-neu'(){const daten=await frage('Vorlage anlegen','','Speichern',feld('titel','Titel','','maxlength="60" required')+textfeld('text','Text','',3000,6,'required'));if(daten)uebernimm(await api('vorlage/speichern',{projekt:d.projekt.id,...daten}),'Vorlage gespeichert.');},
  async 'vorlage-weg'(el){if(await frage('Vorlage entfernen?','<p>Sie erscheint dann nicht mehr in der Auswahl.</p>','Entfernen'))uebernimm(await api('vorlage/entfernen',{projekt:d.projekt.id,vorlage:el.dataset.id}),'Entfernt.');},
  async gedaechtnis(el){uebernimm(await api('gedaechtnis/entscheiden',{projekt:d.projekt.id,eintrag:el.dataset.id,status:el.dataset.status}),el.dataset.status==='gilt'?'Gemerkt.':'Entfernt.');},
  async 'projekt-neu'(){
    const daten=await frage('Neues Projekt','<p>Regeln, Gedächtnis, Aufträge und Kosten sind je Projekt getrennt.</p>','Anlegen',wahl('art','Startregeln',d.projektVorlagen.map(v=>[v.id,v.name]),'leer')+projektFelder({name:'',beschreibung:'',repos:[],budgetCent:500}));if(!daten)return;
    uebernimm(await api('projekt/anlegen',{name:daten.name,beschreibung:daten.beschreibung,repos:daten.repos,regeln:d.projektVorlagen.find(v=>v.id===daten.art)?.regeln??'',werkzeuge:String(daten.repos).trim()?['claude']:[],budgetCent:cent(daten.budget)}),'Projekt angelegt.');
  },
  async archiv(){if(!await frage('Projekt ins Archiv?','<p>Es wird nichts gelöscht. Neue Aufträge gibt es dort nicht mehr.</p>','Ins Archiv'))return;const p=d.projekt;await api('projekt/archiv',{projekt:p.id,version:p.version});d=null;merkeProjekt('');await lade('Im Archiv.');},
  async 'claude-weg'(){if(await frage('Claude Code trennen?','<p>Der gespeicherte Schlüssel wird entfernt. Die Aufgabe bei Claude bleibt bestehen.</p>','Trennen'))uebernimm(await api('projekt/claude',{projekt:d.projekt.id,adresse:'',token:''}),'Getrennt.');},
  async anbieter(el){const a=e.anbieter.find(x=>x.id===el.dataset.id),daten=await frage('Schlüssel für '+a.name,`<p>${esc(a.hinweis)} Der Schlüssel wird verschlüsselt gespeichert und nie wieder angezeigt.</p>`,'Speichern',feld('schluessel','Schlüssel','','type="password" autocomplete="new-password" maxlength="400" required'));if(daten)uebernimmE(await api('anbieter',{anbieter:a.id,...daten}),'Gespeichert. Der Router übernimmt den Schlüssel in wenigen Sekunden.');},
  async 'anbieter-weg'(el){if(await frage('Schlüssel entfernen?','<p>Modelle dieses Anbieters antworten dann nicht mehr.</p>','Entfernen'))uebernimmE(await api('anbieter',{anbieter:el.dataset.id,schluessel:''}),'Entfernt.');},
  async 'kundenweg-an'(){if(await frage('Kunden-KI auf EU umstellen?','<p>Bitte nur, wenn beides erledigt ist:</p><p>1. Der Vertrag zur Auftragsverarbeitung mit EUrouter ist abgeschlossen.</p><p>2. Der Datenschutztext der Webseite nennt EUrouter statt Google.</p>','Beides erledigt, umstellen'))uebernimmE(await api('kundenweg',{an:true,projekt:d.projekt.id,bestaetigt:true}),'Umgestellt.');},
  async 'kundenweg-aus'(){if(await frage('Zurück auf Google?','<p>Fragen und Fotos gehen dann wieder an Google Gemini. Der Datenschutztext muss dazu passen.</p>','Zurückstellen'))uebernimmE(await api('kundenweg',{an:false}),'Zurückgestellt.');},
  async rolle(el){
    const r=e.rollen.find(x=>x.id===el.dataset.id),werte=e.modelle.filter(m=>r.id!=='kunde'||m.eu).map(m=>[m.id,m.name+' ('+m.ein.toLocaleString('de-DE')+' / '+m.aus.toLocaleString('de-DE')+' $)']);
    const daten=await frage('Modell für '+r.name,'<p>Preise je 1 Mio. Tokens, Eingabe / Ausgabe. Fällt das Modell aus, übernimmt die Reserve von selbst.</p>','Übernehmen',wahl('eins','Modell',werte,r.modelle[0])+wahl('zwei','Reserve',[['','Keine'],...werte],r.modelle[1]??'')+wahl('drei','Zweite Reserve',[['','Keine'],...werte],r.modelle[2]??''));if(daten)uebernimmE(await api('rolle',{rolle:r.id,liste:[daten.eins,daten.zwei,daten.drei]}),'Übernommen.');
  },
  async 'modell-neu'(){const daten=await frage('Modell hinzufügen','<p>Kennung und Preise stehen beim Anbieter. Ohne Preis greift kein Budget.</p>','Hinzufügen',feld('id','Kennung','','placeholder="openrouter/anbieter/modell" autocapitalize="off" required')+feld('name','Name','','maxlength="60" required')+feld('ein','Eingabe ($ je 1 Mio. Tokens)','','type="number" min="0" step="any" inputmode="decimal" required')+feld('aus','Ausgabe ($ je 1 Mio. Tokens)','','type="number" min="0" step="any" inputmode="decimal" required')+wahl('bild','Kann Bilder lesen',[['nein','Nein'],['ja','Ja']],'nein'));if(daten)uebernimmE(await api('modell',{id:daten.id,name:daten.name,ein:Number(daten.ein),aus:Number(daten.aus),bild:daten.bild==='ja'}),'Hinzugefügt.');},
  async test(){melde('Verbindung wird getestet …');const neu=await api('test',{}),t=neu.weg.test;uebernimmE(neu,t.ok?'Verbindung steht. '+t.modell+' hat geantwortet.':'');if(!t.ok)melde(t.fehler,'fehler');},
  async schluessel(){if(await frage('Router-Schlüssel erneuern?','<p>Alle alten Schlüssel sind sofort ungültig. Das Panel bekommt neue. Deine Anbieter-Schlüssel bleiben.</p>','Erneuern'))uebernimmE(await api('router/schluessel',{}),'Erneuert.');}
};
const FORM={
  'cp-projektform':async form=>uebernimm(await api('projekt/speichern',{id:d.projekt.id,version:d.projekt.version,...projektDaten(form)}),'Gespeichert.'),
  'cp-merken':async form=>uebernimm(await api('gedaechtnis/merken',{projekt:d.projekt.id,text:form.elements.text.value,art:form.elements.art.value}),'Gemerkt.'),
  'cp-claude':async form=>uebernimm(await api('projekt/claude',{projekt:d.projekt.id,adresse:form.elements.adresse.value,token:form.elements.token.value}),'Gespeichert.'),
  'cp-anweisung':async form=>uebernimmE(await api('anweisung',{text:form.elements.text.value}),'Gespeichert.'),
  'cp-grenzen':async form=>{const {aufgabe,...rest}=Object.fromEntries(new FormData(form));uebernimmE(await api('grenzen',{grenzen:Object.fromEntries(Object.entries(rest).map(([k,v])=>[k,cent(v)])),aufgabeCent:cent(aufgabe)}),'Grenzen gespeichert.');}
};
async function mitSperre(el,tun){if(el.disabled)return;el.disabled=true;try{await tun();}catch(error){melde(error.message,'fehler');status.scrollIntoView({block:'center'});}finally{el.disabled=false;}}
body.addEventListener('click',event=>{const el=event.target.closest('[data-aktion]');if(el&&Object.hasOwn(AKTION,el.dataset.aktion))mitSperre(el,()=>AKTION[el.dataset.aktion](el));});
body.addEventListener('input',event=>{if(event.target.id==='cp-suche'){suche=event.target.value;$('cp-treffer').innerHTML=gedaechtnisTreffer();return;}if(event.target.closest('form'))geaendert=true;});
body.addEventListener('submit',event=>{event.preventDefault();const form=event.target,sender=event.submitter??form.querySelector('[type=submit]');if(sender&&Object.hasOwn(FORM,form.id))mitSperre(sender,()=>FORM[form.id](form));});
eingabe.addEventListener('submit',event=>{event.preventDefault();const text=nachricht.value.trim();if(text||anhaenge.length)sprich(text||'Sieh dir den Anhang an und sag mir das Wichtigste.',[...anhaenge]);});
$('cp-anhang').addEventListener('click',()=>$('cp-datei').click());
$('cp-leeren').addEventListener('click',()=>leere());
$('cp-datei').addEventListener('change',event=>{anhaenge=[...anhaenge,...event.target.files].slice(0,8);event.target.value='';zeichneAnhaenge();});
$('cp-anhaenge').addEventListener('click',event=>{const el=event.target.closest('[data-anhang-weg]');if(el){anhaenge.splice(Number(el.dataset.anhangWeg),1);zeichneAnhaenge();}});
nachricht.addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();eingabe.requestSubmit();}});
auswahl.addEventListener('change',()=>{chat='';lade('',auswahl.value);});
window.addEventListener('hashchange',()=>lade());
window.addEventListener('beforeunload',event=>{if(geaendert)event.preventDefault();});
$('cp-mikro').innerHTML=voiceButton;mountChatVoice($('cp-mikro').querySelector('button'),nachricht,{report:(text,fehler)=>melde(text,fehler?'fehler':'')});
// Läuft ein Auftrag, wird der Stand ruhig nachgeladen. Nie, während Lars tippt oder ein Dialog offen ist.
setInterval(()=>{if(document.hidden||beschaeftigt||geaendert||dialog.open||!d||!['auftraege','freigaben'].includes(bereich())||!d.auftraege.some(a=>['laeuft','wartet'].includes(a.status)))return;lade(' ');},20000);
lade();
