// KI-Zentrale (nur Lars). Zeigt Entwürfe und Vorschläge, speichert Entscheidungen. Jede Prüfung macht der Server.
// Kein Inline-Skript, kein Inline-Stil: Die Seite läuft unter der strengen CSP des Panels.
const $=id=>document.getElementById(id),body=$('kz-body'),status=$('kz-status'),tabs=$('kz-tabs'),dialog=$('kz-dialog');
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const euro=value=>value===null||value===undefined?'–':Number(value).toLocaleString('de-DE')+' €';
const zeitForm=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}),tagForm=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'});
const zeit=value=>value?zeitForm.format(new Date(value)):'',tag=value=>value?tagForm.format(new Date(String(value).length===10?value+'T12:00:00Z':value)):'';
const BEREICHE=[['heute','Heute'],['regeln','Wertregeln'],['n8n','n8n'],['berichte','Berichte'],['betrieb','Schalter']];
const PAKET={classic:'Classic',signature:'Signature',ceramic:'Ceramic',high_end:'Ceramic High End'},WIRKUNG={normal:'Normaler Preis',empfehlung:'Paket empfehlen',begutachtung:'Begutachtung'};
const ERGEBNIS={normal:'Normaler Preis',empfehlung:'Höherwertiges Paket empfehlen',begutachtung:'Persönliche Begutachtung',frage:'Rückfrage nötig',ohne_wert:'Ohne Wert, normaler Ablauf'};
let regel=null,regelVersion=0,offeneAenderung=false,ladeNr=0;

async function api(pfad,daten){
  const antwort=await fetch('/api/ki-zentrale/'+pfad,{method:daten?'POST':'GET',headers:daten?{'Content-Type':'application/json'}:{},body:daten?JSON.stringify(daten):undefined,cache:'no-store',credentials:'same-origin'});
  const wert=await antwort.json().catch(()=>({error:'Die Antwort war nicht lesbar. Bitte neu laden.'}));
  if(antwort.status===401){location.assign('/');throw Error('Bitte neu anmelden.');}
  if(!antwort.ok)throw Error(wert.error??'Das hat nicht geklappt.');return wert;
}
function melde(text,art=''){status.textContent=text;status.dataset.art=art;}
const karte=(titel,inhalt,zahl=null)=>`<section class="dk-card"><div class="card-title"><h3>${esc(titel)}</h3>${zahl===null?'':`<span class="dk-count">${zahl}</span>`}</div>${inhalt}</section>`;
const leer=text=>`<p class="dk-note">${esc(text)}</p>`;
const zeile=(haupt,meta,knoepfe='')=>`<li class="dk-row"><div class="dk-row-main"><strong>${haupt}</strong><span class="dk-meta">${meta}</span></div>${knoepfe?`<div class="dk-row-actions">${knoepfe}</div>`:''}</li>`;
const liste=zeilen=>`<ul class="dk-list">${zeilen.join('')}</ul>`;
const knopf=(text,aktion,daten={},klasse='smallbtn')=>`<button type="button" class="${klasse}" data-aktion="${aktion}"${Object.entries(daten).map(([key,value])=>` data-${key}="${esc(value)}"`).join('')}>${esc(text)}</button>`;
const passLink=id=>`<a class="smallbtn" href="#pass=${esc(id)}">Ansehen</a>`;
const fakten=paare=>`<dl class="kz-facts">${paare.filter(([,wert])=>wert).map(([name,wert])=>`<div><dt>${esc(name)}</dt><dd>${esc(wert)}</dd></div>`).join('')}</dl>`;
const feld=(name,titel,wert,attribute='')=>`<label class="dk-field"><span>${esc(titel)}</span><input name="${name}" value="${esc(wert)}" ${attribute}></label>`;
const wahl=(name,titel,werte,wert,attribute='')=>`<label class="dk-field"><span>${esc(titel)}</span><select name="${name}" ${attribute}>${werte.map(([id,text])=>`<option value="${esc(id)}"${id===wert?' selected':''}>${esc(text)}</option>`).join('')}</select></label>`;

/** Rückfrage vor jedem Schritt mit Wirkung. Der Fokus startet auf „Abbrechen“. */
function frage(titel,inhalt,ja,felder=''){
  return new Promise(resolve=>{
    dialog.innerHTML=`<form method="dialog"><h3 id="kz-dialog-titel">${esc(titel)}</h3>${inhalt}${felder}<div class="actions"><button type="submit" class="smallbtn" value="nein" formnovalidate autofocus>Abbrechen</button><button type="submit" class="primary" value="ja">${esc(ja)}</button></div></form>`;
    dialog.onclose=()=>{const daten=Object.fromEntries(new FormData(dialog.querySelector('form')));dialog.onclose=null;resolve(dialog.returnValue==='ja'?daten:null);};
    dialog.returnValue='';dialog.showModal();
  });
}

// ---------- Heute ----------
async function zeigeHeute(){
  const d=await api('heute');
  const auftrag=a=>zeile(esc(a.fahrzeug),esc([a.nummer,a.paket,a.start?zeit(a.start):'seit '+tag(a.seit)].filter(Boolean).join(' · ')),passLink(a.id));
  return `${karte('Zu prüfen',d.pruefliste.length?liste(d.pruefliste.map(p=>zeile(esc(p.titel),esc(p.grund),(p.auftrag?passLink(p.auftrag):'')+knopf('Erledigt','pruefpunkt',{id:p.id})))):leer('Kein unsicherer Fall offen.'),d.pruefliste.length)}
  ${karte('Neue Anfragen',d.anfragen.length?liste(d.anfragen.map(auftrag)):leer('Keine offene Anfrage.'),d.anfragen.length)}
  ${karte('Entwürfe zum Prüfen',d.entwuerfe.length?liste(d.entwuerfe.map(e=>zeile(esc(e.label),esc(e.nummer+' · '+e.text.replace(/\s+/g,' ').slice(0,90))+' …',passLink(e.auftrag)))):leer('Kein Entwurf wartet.'),d.entwuerfe.length)}
  ${karte('Termine der nächsten 7 Tage',d.termine.length?liste(d.termine.map(auftrag)):leer('Kein Termin eingetragen.'),d.termine.length)}
  ${d.angebote.length?karte('Angebote ohne Antwort',liste(d.angebote.map(auftrag)),d.angebote.length):''}
  ${d.datenanfragen.length?karte('Wünsche zu Kundendaten',liste(d.datenanfragen.map(a=>zeile(a.art==='loeschung'?'Löschung gewünscht':'Auskunft gewünscht',esc(a.email+' · '+tag(a.zeit))+'<br>Bitte innerhalb eines Monats beantworten. Rechnungen musst du aufbewahren.',knopf('Erledigt','datenwunsch',{id:a.id})))),d.datenanfragen.length):''}
  ${d.vorschlaege.length?karte('Vorschläge für deine Regeln',liste(d.vorschlaege.map(v=>zeile(esc(v.titel),esc(v.grund),knopf(v.uebernehmbar?'In den Entwurf':'Gesehen','vorschlag',{id:v.id,ja:1})+(v.uebernehmbar?knopf('Ablehnen','vorschlag',{id:v.id}):'')))),d.vorschlaege.length):''}`;
}

// ---------- Fahrzeugpass ----------
let pass=null,partnerZugaenge=[];
async function zeigePass(id){
  [pass,{partner:partnerZugaenge}]=await Promise.all([api('pass?auftrag='+encodeURIComponent(id)),api('partner')]);return passHtml();
}
function passHtml(){
  const p=pass,b=p.bewertung,empfaenger=[p.kunde.name,p.kunde.email||p.kunde.telefon].filter(Boolean).join(' · ')||'Kunde ohne Kontaktdaten';
  const arten=[['antwort','Antwort'],['terminerinnerung','Terminerinnerung'],['checkliste','Checkliste'],['uebergabe','Übergabetext'],['bewertung','Bewertung'],['pflege','Pflegehinweis']].filter(([art])=>!p.entwuerfe.some(e=>e.art===art)&&(art!=='terminerinnerung'||p.termin));
  return `<div class="dk-row-actions"><a class="smallbtn" href="#heute">Zurück</a><a class="smallbtn" href="/#auftrag=${esc(p.id)}">Auftrag öffnen</a></div>
  ${p.widersprueche.length?`<div class="kz-warn">${p.widersprueche.map(esc).join('<br>')}</div>`:''}
  ${karte((p.bezeichnung||'Fahrzeug offen')+' · '+p.nummer,fakten([['Status',p.status],['Kunde',empfaenger],['Baujahr',p.fahrzeug.baujahr],['Größe',p.klasse],['Zustand',p.zustand],['Ziel',p.ziel],['Paket',p.paket?.titel],['Zusätze',p.zusaetze.map(z=>typeof z==='string'?z:z.label??z.title??'').filter(Boolean).join(', ')],['Preis laut Konfigurator',p.preisEur===null?'':euro(p.preisEur)],['Termin',p.termin?zeit(p.termin.start):''],['Protokolle',[p.protokolle.annahme&&'Annahme',p.protokolle.rueckgabe&&'Rückgabe'].filter(Boolean).join(', ')],['Fotos',p.fotos.anzahl?p.fotos.anzahl+(p.fotos.vorschlaege.length?', davon '+p.fotos.vorschlaege.length+' ohne Abschnitt':''):''],['Nachricht',p.nachricht],['Frühere Aufträge',p.frueher.map(f=>f.wg+' '+(f.fahrzeug??'')).join(', ')]])
    +(p.fotos.vorschlaege.length?`<div class="actions">${knopf('Fotos nach Aufnahmezeit einsortieren','fotos')}</div>`:''))}
  ${karte('Einschätzung (nur für dich, ändert keinen Preis)',b?fakten([['Ergebnis',ERGEBNIS[b.korrektur?.ergebnis??b.ergebnis]+(b.korrektur?' (von dir geändert)':'')],['Warum',b.grund],['Wertspanne',b.wert?euro(b.wert.vonEur)+' bis '+euro(b.wert.bisEur):''],['Quelle',b.wert?b.wert.quelle+', Stand '+tag(b.wert.stand)+', Sicherheit '+b.wert.sicherheit:''],['Regel',b.regelNr?'Fassung '+b.regelNr:'Startregel']])+`<div class="actions">${knopf('Ergebnis ändern','korrektur',{id:b.id})}${knopf('Neu einschätzen','bewerten')}</div>`:leer('Noch keine Einschätzung.')+`<div class="actions">${knopf('Jetzt einschätzen','bewerten')}</div>`)}
  ${p.entwuerfe.map(e=>karte(e.label,`<form class="dk-form" data-entwurf="${esc(e.id)}" data-version="${e.version}"><p class="dk-meta">${e.intern?'Nur für die Werkstatt.':'Für: '+esc(empfaenger)} · ${e.quelle==='ki'?'Von KI formuliert':'Aus geprüften Angaben'} · ${e.status==='freigegeben'?'Geprüft':e.status==='verworfen'?'Verworfen':'Noch nicht geprüft'}</p><label class="dk-field"><span>Text</span><textarea name="text" rows="${Math.min(16,Math.max(5,e.text.split('\n').length+3))}" maxlength="4000">${esc(e.text)}</textarea></label><div class="actions">${knopf('Geprüft und kopieren','entwurf-frei',{},'primary')}${knopf('Speichern','entwurf-speichern')}${knopf('Neu schreiben','entwurf-neu',{art:e.art})}${knopf('Verwerfen','entwurf-weg')}</div><p class="dk-meta">Gesendet wird hier nichts. Den kopierten Text schickst du selbst aus dem Auftrag.</p></form>`)).join('')}
  ${arten.length?karte('Neuer Entwurf',`<div class="actions">${arten.map(([art,name])=>knopf(name,'entwurf-neu',{art})).join('')}</div>`):''}
  ${p.garantie?karte('Garantie',fakten([['Gilt',tag(p.garantie.beginn)+' bis '+tag(p.garantie.ende)],['Jährliche Kontrolle',p.garantie.kontrollen.map(tag).join(', ')]])):p.garantieMoeglich?karte('Garantie',leer('Ceramic High End ist fertig. Mit deiner Bestätigung sieht der Kunde die Garantie im Kundenportal.')+`<div class="actions">${knopf('Garantie bestätigen','garantie')}</div>`):''}
  ${partnerZugaenge.length?karte('Partnerbetrieb',leer('Der Partner sieht nur Auto, Leistung und Hinweis. Keine Kundendaten, keine Preise.')+`<div class="actions">${knopf('Partner beauftragen','partner')}</div>`):''}`;
}

// ---------- Wertregeln ----------
let regelStand=null;
async function zeigeRegeln(){regelStand=await api('regeln');regel=structuredClone(regelStand.entwurf.regel);regelVersion=regelStand.entwurf.version;offeneAenderung=false;return regelnHtml();}
function regelnHtml(){
  const s=regelStand,sonder=regel.sonderfahrzeuge;
  return `<p class="dk-gate"><span><strong>Kein Aufschlag auf Kundenpreise.</strong> Der Fahrzeugwert wirkt nur auf Empfehlung und Begutachtung.${s.entwurf.geaendert?' <strong>Dein Entwurf ist noch nicht veröffentlicht.</strong>':''}</span></p>
  ${karte('Wertstufen',`<form id="kz-stufen">${regel.stufen.map((st,i)=>`<fieldset class="kz-stufe" data-stufe="${i}"><legend>Stufe ${i+1}</legend><div class="dk-fields">${feld('label','Name',st.label,'maxlength="60" required')}${feld('abEur','Ab Fahrzeugwert in €',st.abEur,`type="number" min="0" max="5000000" step="1" inputmode="numeric" required${i?'':' disabled'}`)}${wahl('wirkung','Was passiert',Object.entries(WIRKUNG),st.wirkung)}${st.wirkung==='empfehlung'?wahl('paket','Empfohlenes Paket',Object.entries(PAKET),st.paket):''}</div><details><summary>Aufschlag durchrechnen (nur Probe)</summary><div class="dk-fields">${Object.entries(PAKET).map(([id,name])=>feld('auf-'+id,name+' in €',st.aufschlagEur[id],'type="number" min="0" max="500" step="1" inputmode="numeric"')).join('')}</div></details>${i&&regel.stufen.length>2?`<div class="actions">${knopf('Stufe entfernen','stufe-weg',{i})}</div>`:''}</fieldset>`).join('')}
    <div class="kz-stufe"><div class="dk-fields">${wahl('sicherheitMin','Wert zählt ab Sicherheit',[['niedrig','Niedrig'],['mittel','Mittel'],['hoch','Hoch']],regel.sicherheitMin)}${wahl('grenzfall','Wert liegt genau an der Grenze',[['begutachtung','Begutachtung'],['frage','Rückfrage']],regel.grenzfall)}${feld('wertGueltigTage','Wert gilt so viele Tage',regel.wertGueltigTage,'type="number" min="1" max="730" step="1" inputmode="numeric" required')}</div><div class="actions">${regel.stufen.length<8?knopf('Stufe hinzufügen','stufe-neu'):''}</div></div></form>`)}
  ${karte('Eigene Fahrzeuge',leer('Dein Eintrag geht immer vor. So kannst du einem Auto einen Wert geben oder es immer begutachten.')+(sonder.length?liste(sonder.map((x,i)=>zeile(esc(x.marke+' '+x.modell),esc([x.baujahrVon||x.baujahrBis?(x.baujahrVon??'…')+' bis '+(x.baujahrBis??'…'):'',x.wertVonEur===null?'':euro(x.wertVonEur)+' bis '+euro(x.wertBisEur)+', '+x.quelle,x.begutachtung?'immer begutachten':'',x.notiz].filter(Boolean).join(' · ')),knopf('Entfernen','sonder-weg',{i})))):'')+`<div class="actions">${knopf('Fahrzeug hinzufügen','sonder-neu')}</div>`,sonder.length)}
  <div class="actions">${knopf('Entwurf speichern','regel-speichern')}${knopf('Vorschau und veröffentlichen','regel-vorschau',{},'primary')}</div><div id="kz-vorschau"></div>
  ${s.papierkorb.length?karte('Papierkorb',liste(s.papierkorb.map(x=>zeile(esc(x.name),'Entfernt am '+esc(zeit(x.zeit)),knopf('Wiederherstellen','regel-holen',{id:x.id}))))):''}
  ${karte('Fassungen',liste([...s.fassungen.map((f,i)=>zeile('Fassung '+f.nr+(i?'':' (gilt jetzt)'),esc([zeit(f.zeit),f.zurueckAuf===null?'':'zurückgesetzt auf '+(f.zurueckAuf||'Startregel'),f.notiz].filter(Boolean).join(' · ')),i?knopf('Diese wieder verwenden','regel-zurueck',{nr:f.nr}):'')),zeile('Startregel'+(s.fassungen.length?'':' (gilt jetzt)'),'Aus dem Fahrzeugwert-Konzept vom 24.12.2026',s.fassungen.length?knopf('Diese wieder verwenden','regel-zurueck',{nr:0}):'')]))}`;
}
function leseStufen(){
  const form=$('kz-stufen');if(!form)return;
  for(const satz of form.querySelectorAll('[data-stufe]')){
    const st=regel.stufen[Number(satz.dataset.stufe)],wert=name=>satz.querySelector(`[name="${name}"]`)?.value;
    st.label=wert('label').trim();st.abEur=Number(wert('abEur'));st.wirkung=wert('wirkung');st.paket=st.wirkung==='empfehlung'?wert('paket')??'signature':null;
    for(const id of Object.keys(PAKET))st.aufschlagEur[id]=Number(wert('auf-'+id));
  }
  regel.sicherheitMin=form.elements.sicherheitMin.value;regel.grenzfall=form.elements.grenzfall.value;regel.wertGueltigTage=Number(form.elements.wertGueltigTage.value);
}
async function speichereRegel(){leseStufen();regelStand=await api('regeln/entwurf',{regel,version:regelVersion});regel=structuredClone(regelStand.entwurf.regel);regelVersion=regelStand.entwurf.version;offeneAenderung=false;}
const vorschauHtml=v=>karte('Vorschau mit Testfahrzeugen',`${v.konflikteAnzahl?`<div class="kz-warn">${v.konflikteAnzahl} Preiskonflikte in der Probe:<br>${v.konflikte.map(esc).join('<br>')}</div>`:''}<div class="kz-tabelle"><table><thead><tr><th scope="col">Auto</th><th scope="col">Ergebnis</th><th scope="col">Warum</th>${v.aufschlaege?'<th scope="col">Probe Signature</th>':''}</tr></thead><tbody>${v.beispiele.map(b=>`<tr><td>${esc(b.name)}<br><small>${b.wert?euro(b.wert.vonEur)+' bis '+euro(b.wert.bisEur):'ohne Wert'}</small></td><td>${esc(ERGEBNIS[b.ergebnis])}${b.paket?'<br><small>'+esc(PAKET[b.paket])+'</small>':''}</td><td>${esc(b.grund)}</td>${v.aufschlaege?`<td>${euro(b.preise[1].heute)}, Probe ${euro(b.preise[1].probe)}</td>`:''}</tr>`).join('')}</tbody></table></div><p class="dk-note">Die Kundenpreise bleiben in jedem Fall gleich.</p><div class="actions">${knopf('Veröffentlichen …','regel-live',{summe:v.pruefsumme},'primary')}</div>`);

// ---------- n8n ----------
let n8n=null;
async function zeigeN8n(){n8n=await api('n8n');return n8nHtml();}
function n8nHtml(){
  const s=n8n,t=s.test,gruen=Boolean(t?.hin&&t?.zurueck),stand=s.notAus?'Not-Aus ist an. Es geht nichts hinaus und nichts kommt herein.':s.automatik?'Automatik läuft.':gruen?'Verbindung geprüft. Automatik ist noch aus.':s.eingerichtet?'Daten sind gespeichert. Bitte testen.':'Noch nicht verbunden.';
  return `<p class="dk-gate"><span><strong>${esc(stand)}</strong> n8n bekommt nur Auftragsnummer und Termin, nie Name, Telefon oder E-Mail.</span></p>
  ${karte('In vier Schritten verbinden',`<ol class="kz-schritte">
    <li><strong>Workflow importieren.</strong> Datei laden, dann in n8n einen neuen Workflow öffnen, oben rechts „…“ und „Import from file“ wählen.<div class="actions"><a class="smallbtn" href="/api/ki-zentrale/n8n/workflow.json" download="white-gloss-n8n-workflow.json">Workflow-Datei laden</a></div></li>
    <li><strong>Geheimnis anlegen.</strong> Unten „Geheimnis erzeugen“ und kopieren. In n8n den Schritt „Signatur berechnen“ öffnen, neues Zugangsdatum „White-Gloss Panel“ anlegen und das Geheimnis bei „Hmac Secret“ einfügen. Bei „Rückmeldung unterschreiben“ dasselbe Zugangsdatum wählen. Workflow veröffentlichen.</li>
    <li><strong>Daten eintragen.</strong> In n8n den Schritt „Eingang vom Panel“ öffnen und die „Production URL“ kopieren. Hier einfügen und speichern.</li>
    <li><strong>Test drücken, Automatik einschalten.</strong> Erst wenn beide Richtungen grün sind, lässt sich die Automatik einschalten.</li></ol>`)}
  ${karte('n8n verbinden',`<form class="dk-form" id="kz-n8n" autocomplete="off"><div class="dk-fields">${feld('adresse','n8n-Adresse',s.adresse,'type="url" required placeholder="https://dein-name.app.n8n.cloud" inputmode="url"')}${feld('webhook','Webhook-Adresse (Production URL)',s.webhook,'type="url" required placeholder="https://…/webhook/white-gloss-panel" inputmode="url"')}<label class="dk-field"><span>${s.geheimnisHinterlegt?'Geheimnis (gespeichert, leer lassen zum Behalten)':'Geheimnis'}</span><input class="kz-geheim" name="geheimnis" type="password" autocomplete="new-password" spellcheck="false" minlength="32" maxlength="200" ${s.geheimnisHinterlegt?'':'required'}></label></div>
    <div class="actions">${knopf('Geheimnis erzeugen und kopieren','n8n-geheimnis')}<button type="submit" class="primary">Speichern</button></div><p class="dk-meta">Das Geheimnis liegt verschlüsselt auf dem Server. Es wird danach nie wieder angezeigt.</p></form>`)}
  ${karte('Test und Automatik',`<div><div class="kz-schalter"><div>Verbindung${`<small>${t?`${t.hin?'Panel zu n8n: grün':'Panel zu n8n: '+esc(t.fehler||'fehlgeschlagen')}<br>${t.zurueck?'n8n zu Panel: grün':t.hin?'n8n zu Panel: noch keine Rückmeldung. Bitte prüfen, ob beide Schritte dasselbe Zugangsdatum haben.':'n8n zu Panel: noch nicht geprüft'}<br>${esc(zeit(t.zeit))}`:'Noch nicht getestet.'}</small>`}</div>${knopf('Test','n8n-test')}</div>
    <div class="kz-schalter"><div>Automatik<small>Schickt neue Ereignisse an n8n. Ergebnis sind Entwürfe und Hinweise im Panel.</small></div>${knopf(s.automatik?'Ausschalten':'Einschalten','n8n-automatik',{an:s.automatik?'':1})}</div>
    <div class="kz-schalter"><div>Not-Aus<small>Stoppt sofort beide Richtungen.</small></div>${knopf(s.notAus?'Aufheben':'Not-Aus','n8n-notaus',{an:s.notAus?'':1},s.notAus?'smallbtn':'smallbtn danger')}</div></div>`)}
  ${karte('Letzte Ereignisse',s.ereignisse.length?leer(`${s.zahlen.gesendet} gesendet, ${s.zahlen.wartet} warten, ${s.zahlen.fehler} mit Fehler`)+liste(s.ereignisse.map(e=>zeile(esc(e.typ),esc([e.status==='gesendet'?'Gesendet '+zeit(e.gesendet):e.status==='fehler'?'Fehlgeschlagen nach '+e.versuche+' Versuchen':'Wartet'+(e.naechster?', nächster Versuch '+zeit(e.naechster):''),e.fehler].filter(Boolean).join(' · ')),e.status==='gesendet'?'':knopf('Noch einmal','n8n-nochmal',{id:e.id})))):leer('Noch keine Ereignisse.'))}
  ${s.rueckmeldungen.length?karte('Rückmeldungen von n8n',liste(s.rueckmeldungen.map(r=>zeile(esc(r.ergebnis||r.aufgabe),esc(zeit(r.zeit)))))):''}`;
}

// ---------- Berichte ----------
async function zeigeBerichte(){
  const d=await api('berichte'),zahlen=z=>`<dl class="kz-zahlen">${[['Besucher',z.besuch],['Konfigurator gestartet',z.konfigurator_start],['Bis zur Übersicht',z.konfigurator_uebersicht],['Anfragen',z.anfragen],['Kunden geworden',z.kunden],['Stunden bis zum Angebot',z.antwortStunden??'–'],['Wiederkehrer gesamt',z.wiederkehrer],['Bewertungen im Portal',z.bewertungen+(z.sterne?' ('+z.sterne.toLocaleString('de-DE')+')':'')],['Fragen an die Hilfe',z.ki_frage],['davon ohne Antwort',z.ki_ohne_antwort],['Von dir korrigiert',z.kiKorrigiert+' von '+z.kiBewertet],['Kosten KI und Wertdienst',(z.kosten.cent/100).toLocaleString('de-DE',{style:'currency',currency:'EUR'})]].map(([name,wert])=>`<div><dt>${esc(name)}</dt><dd>${esc(wert)}</dd></div>`).join('')}</dl>${Object.keys(z.pakete).length?`<p class="dk-note">Pakete: ${esc(Object.entries(z.pakete).map(([name,n])=>name+' '+n).join(', '))}</p>`:''}`;
  return `${karte('Diese Woche',zahlen(d.dieseWoche)+leer('Nur Summen. Es werden keine Personen verfolgt.'))}
  <div class="actions">${knopf('Bericht der letzten Woche erstellen','bericht')}</div>
  ${d.berichte.map(b=>karte('Woche ab '+tag(b.woche),(b.hinweise.length?`<div class="kz-warn">${b.hinweise.map(esc).join('<br>')}</div>`:'')+zahlen(b.zahlen))).join('')}`;
}

// ---------- Schalter ----------
let betrieb=null;
const HINWEIS={wertdienst:'Fragt einen Fahrzeugwert ab. Es ist noch kein Dienst angeschlossen.',webseitenKi:'Beantwortet Fragen nur aus deinen eigenen, geprüften Antworten.',externeKi:'Schickt Fragen und Entwürfe ohne Namen, Telefon und E-Mail an deinen KI-Anbieter. Erst einschalten, wenn Datenschutztext und Vertrag stehen.',fotoErkennung:'Schickt ein Foto des Kunden an den KI-Anbieter, um Marke und Modell vorzuschlagen. Erst einschalten, wenn der Datenschutztext das nennt.'};
async function zeigeBetrieb(){betrieb=await api('betrieb');return betriebHtml();}
const betriebHtml=()=>`${karte('Ein und aus',`<div>${betrieb.schalter.map(s=>`<div class="kz-schalter"><div>${esc(s.label)}: ${s.an?'an':'aus'}<small>${esc(HINWEIS[s.key]??'')}</small></div>${knopf(s.an?'Ausschalten':'Einschalten','schalter',{key:s.key,an:s.an?'':1})}</div>`).join('')}</div>`)}
  ${karte('Kostenbremse',`<form class="dk-form" id="kz-budget"><div class="dk-fields">${feld('aufrufeTag','Höchstens Abrufe am Tag',betrieb.budget.aufrufeTag,'type="number" min="0" max="5000" step="1" inputmode="numeric" required')}${feld('euroMonat','Höchstens € im Monat',betrieb.budget.centMonat/100,'type="number" min="0" max="1000" step="1" inputmode="numeric" required')}</div><div class="actions"><button type="submit" class="smallbtn">Speichern</button></div><p class="dk-meta">Diesen Monat: ${betrieb.kosten.length?esc(betrieb.kosten.map(k=>k.dienst+' '+k.aufrufe+' Abrufe, '+(k.cent/100).toLocaleString('de-DE',{style:'currency',currency:'EUR'})).join(' · ')):'keine Abrufe'}</p></form>`)}
  ${karte('Qualitätswache',leer('Vergleicht Webseite und Panel: Seiten, Preise, offene Entwürfe.')+`<div class="actions">${knopf('Jetzt prüfen','qualitaet')}</div><div id="kz-qualitaet"></div>`)}
  ${karte('Protokoll',betrieb.protokoll.length?liste(betrieb.protokoll.map(p=>zeile(esc(p.was),esc(zeit(p.zeit)+' · '+(p.wer==='betreiber'?'du':p.wer))))):leer('Noch nichts geändert.'))}`;

// ---------- Ablauf ----------
const SEITE={heute:zeigeHeute,regeln:zeigeRegeln,n8n:zeigeN8n,berichte:zeigeBerichte,betrieb:zeigeBetrieb};
async function zeige(meldung=''){
  const nr=++ladeNr,ziel=location.hash.slice(1),passId=ziel.startsWith('pass=')?ziel.slice(5):'',bereich=Object.hasOwn(SEITE,ziel)?ziel:'heute';
  tabs.innerHTML=BEREICHE.map(([id,name])=>`<a href="#${id}"${id===bereich?' aria-current="page"':''}>${name}</a>`).join('');
  if(!meldung)melde('Wird geladen …');
  try{const html=passId?await zeigePass(passId):await SEITE[bereich]();if(nr!==ladeNr)return;body.innerHTML=html;melde(meldung);}
  catch(error){if(nr!==ladeNr)return;body.innerHTML=`<div class="actions">${knopf('Neu laden','neu')}</div>`;melde(error.message,'fehler');}
}
async function kopiere(text){try{await navigator.clipboard.writeText(text);return true;}catch{return false;}}
const entwurfForm=el=>{const form=el.closest('[data-entwurf]');return {id:form.dataset.entwurf,version:Number(form.dataset.version),text:form.elements.text.value};};
async function entwurfSpeichern(el,art){const daten=entwurfForm(el);await api('entwurf/entscheiden',{...daten,status:art});return daten.text;}
const passNeu=async(pfad,daten={})=>{pass=await api(pfad,{auftrag:pass.id,...daten});body.innerHTML=passHtml();};

const AKTION={
  neu:()=>zeige(),
  async pruefpunkt(el){const daten=await frage('Als erledigt ablegen?','<p>Der Punkt verschwindet aus der Liste und bleibt im Protokoll.</p>','Erledigt',feld('entscheidung','Notiz (optional)','','maxlength="300"'));if(!daten)return;await api('pruefliste/erledigen',{id:el.dataset.id,...daten});await zeige('Erledigt.');},
  async datenwunsch(el){const daten=await frage('Wunsch erledigt?','<p>Hier wird nichts gelöscht. Bitte nur bestätigen, wenn du den Wunsch bearbeitet und dem Kunden geantwortet hast.</p>','Ja, erledigt',feld('notiz','Notiz (optional)','','maxlength="300"'));if(!daten)return;await api('daten/erledigen',{id:el.dataset.id,...daten});await zeige('Erledigt.');},
  async vorschlag(el){await api('vorschlag/entscheiden',{id:el.dataset.id,annehmen:Boolean(el.dataset.ja)});await zeige(el.dataset.ja?'Übernommen. Regeln gelten erst nach „Veröffentlichen“.':'Abgelehnt.');},
  async bewerten(){await passNeu('bewertung/neu');melde('Neu eingeschätzt.');},
  async korrektur(el){const daten=await frage('Ergebnis ändern','<p>Deine Änderung gilt für diesen Auftrag. Daraus entsteht höchstens ein Vorschlag für deine Regeln.</p>','Speichern',wahl('ergebnis','Richtig ist',Object.entries(WIRKUNG),'normal')+feld('notiz','Warum (optional)','','maxlength="300"'));if(!daten)return;await passNeu('bewertung/korrigieren',{id:el.dataset.id,...daten});melde('Gespeichert.');},
  async 'entwurf-neu'(el){const vorhanden=pass.entwuerfe.some(e=>e.art===el.dataset.art);if(vorhanden&&!await frage('Neu schreiben?','<p>Dein jetziger Text wird ersetzt.</p>','Neu schreiben'))return;await passNeu('entwurf/erstellen',{art:el.dataset.art,neu:vorhanden});melde('Entwurf liegt bereit. Bitte prüfen.');},
  async 'entwurf-frei'(el){const text=await entwurfSpeichern(el,'freigegeben'),ok=await kopiere(text);await zeige(ok?'Geprüft und kopiert. Du kannst den Text jetzt selbst senden.':'Geprüft. Kopieren ging nicht, bitte den Text markieren.');},
  async 'entwurf-speichern'(el){await entwurfSpeichern(el,'entwurf');await zeige('Gespeichert.');},
  async 'entwurf-weg'(el){if(!await frage('Entwurf verwerfen?','<p>Er gilt dann als verworfen. Du kannst ihn später neu schreiben.</p>','Verwerfen'))return;await entwurfSpeichern(el,'verworfen');await zeige('Verworfen.');},
  async fotos(){
    const name={inquiry:'Anfrage',intake:'Annahme',work:'Arbeit',return:'Rückgabe'},zahl={};for(const v of pass.fotos.vorschlaege)zahl[v.stage]=(zahl[v.stage]??0)+1;
    if(!await frage('Fotos einsortieren?',`<p>${esc(Object.entries(zahl).map(([stage,n])=>n+' zu „'+name[stage]+'“').join(', '))}. Es wird nichts gelöscht und nichts für den Kunden freigegeben.</p>`,'Einsortieren'))return;
    let fehler=0;for(const v of pass.fotos.vorschlaege){const r=await fetch('/api/order-media/'+encodeURIComponent(pass.id)+'/'+encodeURIComponent(v.id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({stage:v.stage,shared:v.shared,description:v.description,revision:v.revision})}).catch(()=>null);if(!r?.ok)fehler++;}
    await zeige(fehler?fehler+' Fotos konnten nicht einsortiert werden.':'Fotos sind einsortiert.');
  },
  async garantie(){const daten=await frage('Garantie bestätigen?','<p>Es gilt nur der veröffentlichte Garantietext von Ceramic High End. Das lässt sich nicht zurücknehmen, der Kunde sieht es sofort im Kundenportal.</p>','Garantie bestätigen',feld('beginn','Tag der Rückgabe','','type="date" required'));if(!daten)return;await passNeu('garantie/bestaetigen',daten);melde('Garantie ist eingetragen.');},
  async partner(){const daten=await frage('Partner beauftragen','<p>Bitte keine Kundendaten in den Hinweis schreiben.</p>','Zuteilen',wahl('partner','Partner',partnerZugaenge.map(p=>[p.id,p.email]))+feld('leistung','Leistung','','maxlength="120" required')+feld('hinweis','Hinweis (optional)','','maxlength="600"'));if(!daten)return;await api('partner/anlegen',{auftrag:pass.id,...daten});melde('Zugeteilt. Der Partner sieht es nach der Anmeldung.');},
  'stufe-neu'(){leseStufen();const letzte=regel.stufen.at(-1);let n=regel.stufen.length+1;while(regel.stufen.some(s=>s.id==='stufe-'+n))n++;regel.stufen.push({id:'stufe-'+n,label:'Neue Stufe',abEur:letzte.abEur+10000,wirkung:'begutachtung',paket:null,aufschlagEur:{classic:0,signature:0,ceramic:0,high_end:0}});geaendert();},
  'stufe-weg'(el){leseStufen();regel.stufen.splice(Number(el.dataset.i),1);geaendert('Stufe entfernt. Nach dem Speichern liegt sie im Papierkorb.');},
  'sonder-weg'(el){leseStufen();regel.sonderfahrzeuge.splice(Number(el.dataset.i),1);geaendert('Entfernt. Nach dem Speichern liegt es im Papierkorb.');},
  async 'sonder-neu'(){
    const zahl='type="number" step="1" inputmode="numeric"',d=await frage('Fahrzeug hinzufügen','<p>Mit Wert gelten deine Stufen. Ohne Wert wird das Auto immer begutachtet.</p>','Hinzufügen',`<div class="dk-fields">${feld('marke','Marke','','required maxlength="60"')}${feld('modell','Modell','','required maxlength="60"')}${feld('von','Baujahr ab (optional)','',zahl+' min="1900" max="2100"')}${feld('bis','Baujahr bis (optional)','',zahl+' min="1900" max="2100"')}${feld('wertVon','Wert von € (optional)','',zahl+' min="0" max="5000000"')}${feld('wertBis','Wert bis € (optional)','',zahl+' min="0" max="5000000"')}${feld('quelle','Quelle des Werts','Eigene Einschätzung','maxlength="120"')}${wahl('immer','Immer begutachten',[['','Nein'],['ja','Ja']],'')}</div>${feld('notiz','Notiz (optional)','','maxlength="300"')}`);
    if(!d)return;leseStufen();const n=text=>text===''?null:Number(text),mitWert=d.wertVon!==''||d.wertBis!=='',basis=(d.marke+'-'+d.modell).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60)||'auto';let id=basis,i=2;while(regel.sonderfahrzeuge.some(s=>s.id===id))id=basis+'-'+i++;
    regel.sonderfahrzeuge.push({id,marke:d.marke.trim(),modell:d.modell.trim(),baujahrVon:n(d.von),baujahrBis:n(d.bis),wertVonEur:mitWert?n(d.wertVon)??n(d.wertBis):null,wertBisEur:mitWert?n(d.wertBis)??n(d.wertVon):null,sicherheit:mitWert?'hoch':null,stand:mitWert?new Date().toISOString().slice(0,10):null,quelle:mitWert?d.quelle.trim()||'Eigene Einschätzung':null,begutachtung:d.immer==='ja'||!mitWert,notiz:d.notiz.trim()});geaendert('Hinzugefügt. Bitte speichern.');
  },
  async 'regel-speichern'(){await speichereRegel();body.innerHTML=regelnHtml();melde('Entwurf gespeichert. Er gilt noch nicht.');},
  async 'regel-vorschau'(){await speichereRegel();const v=await api('regeln/vorschau',{});body.innerHTML=regelnHtml();$('kz-vorschau').innerHTML=vorschauHtml(v);$('kz-vorschau').scrollIntoView({block:'start'});melde('Entwurf gespeichert. Vorschau steht unten.');},
  async 'regel-live'(el){const daten=await frage('Regeln veröffentlichen?','<p>Ab jetzt gelten diese Regeln für neue Einschätzungen. Kundenpreise bleiben gleich. Du kannst jederzeit zurück.</p>','Jetzt veröffentlichen',feld('notiz','Notiz (optional)','','maxlength="200"'));if(!daten)return;await api('regeln/veroeffentlichen',{pruefsumme:el.dataset.summe,...daten});await zeige('Veröffentlicht.');},
  async 'regel-zurueck'(el){if(!await frage('Diese Fassung wieder verwenden?','<p>Sie wird als neue Fassung veröffentlicht. Keine Fassung geht verloren.</p>','Wieder verwenden'))return;await api('regeln/zuruecksetzen',{auf:Number(el.dataset.nr)});await zeige('Zurückgesetzt.');},
  async 'regel-holen'(el){await api('regeln/wiederherstellen',{id:el.dataset.id});await zeige('Wieder im Entwurf.');},
  async 'n8n-geheimnis'(){const bytes=crypto.getRandomValues(new Uint8Array(32)),text=[...bytes].map(b=>b.toString(16).padStart(2,'0')).join(''),input=$('kz-n8n').elements.geheimnis;input.value=text;const ok=await kopiere(text);if(!ok)input.type='text';melde(ok?'Kopiert. Jetzt in n8n einfügen, danach hier speichern.':'Kopieren ging nicht. Bitte das Feld markieren und kopieren.');},
  async 'n8n-test'(){melde('Test läuft …');n8n=await api('n8n/testen',{});for(let i=0;i<6&&n8n.test?.hin&&!n8n.test.zurueck;i++){await new Promise(resolve=>setTimeout(resolve,1500));n8n=await api('n8n');}body.innerHTML=n8nHtml();melde(n8n.test?.hin&&n8n.test.zurueck?'Beide Richtungen sind grün.':'Test noch nicht grün. Der Grund steht bei „Verbindung“.',n8n.test?.zurueck?'':'fehler');},
  async 'n8n-automatik'(el){const an=Boolean(el.dataset.an);if(an&&!await frage('Automatik einschalten?','<p>Ab jetzt gehen neue Ereignisse an n8n: Anfrage, Termin, fertiger Auftrag, Wochenbericht, Fehler. Ältere Aufträge bleiben unberührt. An Kunden wird nichts gesendet.</p>','Einschalten'))return;n8n=await api('n8n/automatik',{an});body.innerHTML=n8nHtml();melde(an?'Automatik läuft.':'Automatik ist aus.');},
  async 'n8n-notaus'(el){const an=Boolean(el.dataset.an);if(!an&&!await frage('Not-Aus aufheben?','<p>Wartende Ereignisse gehen dann wieder hinaus, wenn die Automatik an ist.</p>','Aufheben'))return;n8n=await api('n8n/notaus',{an});body.innerHTML=n8nHtml();melde(an?'Gestoppt.':'Not-Aus ist aufgehoben.');},
  async 'n8n-nochmal'(el){await api('n8n/wiederholen',{id:el.dataset.id});await zeige('Noch einmal versucht.');},
  async bericht(){await api('berichte/erstellen',{});await zeige('Bericht ist fertig.');},
  async schalter(el){const an=Boolean(el.dataset.an),s=betrieb.schalter.find(item=>item.key===el.dataset.key);if(an&&s.key!=='webseitenKi'&&!await frage('„'+s.label+'“ einschalten?',`<p>${esc(HINWEIS[s.key]??'')}</p>`,'Einschalten'))return;betrieb=await api('schalter',{key:s.key,an});body.innerHTML=betriebHtml();melde(s.label+(an?' ist an.':' ist aus.'));},
  async qualitaet(){melde('Webseite wird geprüft …');const q=await api('qualitaet/pruefen',{});$('kz-qualitaet').innerHTML=liste([...q.befunde].sort((a,b)=>Number(a.ok)-Number(b.ok)).map(f=>zeile((f.ok?'In Ordnung: ':'Bitte ansehen: ')+esc(f.bereich),esc(f.text))));melde(q.offen?q.offen+' Punkte bitte ansehen.':'Alles in Ordnung.');}
};
function geaendert(text='Geändert. Bitte speichern.'){offeneAenderung=true;body.innerHTML=regelnHtml();melde(text);}
async function mitSperre(el,tun){
  if(el.disabled)return;el.disabled=true;
  try{await tun();}catch(error){melde(error.message,'fehler');status.scrollIntoView({block:'center'});}finally{el.disabled=false;}
}
body.addEventListener('click',event=>{const el=event.target.closest('[data-aktion]');if(el&&Object.hasOwn(AKTION,el.dataset.aktion))mitSperre(el,()=>AKTION[el.dataset.aktion](el));});
body.addEventListener('change',event=>{if(!event.target.closest('#kz-stufen'))return;offeneAenderung=true;if(event.target.name==='wirkung'){leseStufen();body.innerHTML=regelnHtml();}});
body.addEventListener('submit',event=>{
  event.preventDefault();const form=event.target,sender=event.submitter??form.querySelector('[type=submit]');if(!sender)return;
  if(form.id==='kz-n8n')mitSperre(sender,async()=>{n8n=await api('n8n/speichern',Object.fromEntries(new FormData(form)));body.innerHTML=n8nHtml();melde('Gespeichert. Jetzt „Test“ drücken.');});
  if(form.id==='kz-budget')mitSperre(sender,async()=>{const d=new FormData(form);betrieb=await api('budget',{aufrufeTag:Number(d.get('aufrufeTag')),centMonat:Math.round(Number(d.get('euroMonat'))*100)});body.innerHTML=betriebHtml();melde('Kostenbremse gespeichert.');});
});
window.addEventListener('hashchange',()=>zeige());
window.addEventListener('beforeunload',event=>{if(offeneAenderung)event.preventDefault();});
zeige();
