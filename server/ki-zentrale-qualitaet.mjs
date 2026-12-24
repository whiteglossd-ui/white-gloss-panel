// Qualitätswache: vergleicht die öffentliche Webseite mit den Preisen im Panel und zeigt offene Stände. Sie meldet nur, sie ändert nichts.
import {paketPreise} from './ki-zentrale-regeln.mjs';
import {geltendesAngebot} from './ki-zentrale-arbeit.mjs';
import {geltendeRegel,leseEntwurf,pruefsumme} from './ki-zentrale-speicher.mjs';

const WEBSEITE='https://white-gloss.de';
// Ausgewählte Seiten: Einstieg, Preise und die Übersicht für Suchmaschinen und KI.
const WEBSEITE_PRUEFSEITEN=['/','/konfigurator','/preise','/leistungen','/kontakt','/faq','/llms.txt','/sitemap.xml'];
const zahl=eur=>eur.toLocaleString('de-DE');
async function hole(env,pfad){
  const ziel=WEBSEITE+pfad;
  if(env.WEB_ADAPTER)return env.WEB_ADAPTER(ziel);
  const antwort=await fetch(ziel,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{'User-Agent':'White-Gloss-Panel Qualitaetswache'}});
  return {status:antwort.status,text:(await antwort.text()).slice(0,2_000_000)};
}
export async function qualitaetswache(env){
  const {nr,model,angebot}=await geltendesAngebot(env),befunde=[],melde=(ok,bereich,text)=>befunde.push({ok,bereich,text});
  const seiten=await Promise.all(WEBSEITE_PRUEFSEITEN.map(async pfad=>{try{return {pfad,...await hole(env,pfad)};}catch{return {pfad,status:0,text:''};}}));
  for(const {pfad,status,text} of seiten){
    if(status!==200){melde(false,'Seite '+pfad,status?'Antwortet mit Fehler '+status+'.':'Nicht erreichbar.');continue;}
    if(pfad.endsWith('.txt')||pfad.endsWith('.xml'))continue;
    const fehlt=[[/<title>[^<]{10,}<\/title>/i,'Titel'],[/<meta[^>]+name="description"[^>]+content="[^"]{30,}"/i,'Beschreibung'],[/<link[^>]+rel="canonical"/i,'Canonical']].filter(([muster])=>!(/** @type {RegExp} */(muster)).test(text)).map(([,name])=>name);
    melde(!fehlt.length,'Seite '+pfad,fehlt.length?'Es fehlt: '+fehlt.join(', ')+'.':'Erreichbar, Titel und Beschreibung vorhanden.');
  }
  const llms=seiten.find(seite=>seite.pfad==='/llms.txt');
  if(llms?.status===200){
    const klassen=['kompakt','mittelklasse','van_transporter'];
    const tabelle=Object.fromEntries(klassen.map(klasse=>[klasse,paketPreise(model,klasse)[0].preise]));
    for(const paket of angebot.pakete){
      const preise=klassen.map(klasse=>tabelle[klasse][paket.id]).filter(preis=>typeof preis==='number'),fehlend=preise.filter(preis=>!llms.text.includes(zahl(preis)+' €'));
      melde(!fehlend.length,'Preis '+paket.titel,fehlend.length?'Auf der Webseite fehlt '+fehlend.map(preis=>zahl(preis)+' €').join(', ')+'.':'Webseite und Panel sind gleich ('+preise.map(preis=>zahl(preis)+' €').join(', ')+').');
    }
  }
  melde(nr>0,'Pakete & Texte',nr>0?'Freigabe '+nr+' ist veröffentlicht.':'Noch keine eigene Freigabe. Es gelten die eingebauten Preise.');
  const geltend=await geltendeRegel(env),entwurf=await leseEntwurf(env);
  melde(pruefsumme(entwurf.regel)===pruefsumme(geltend.regel),'Wertregeln',pruefsumme(entwurf.regel)===pruefsumme(geltend.regel)?'Kein offener Entwurf.':'Es gibt einen Entwurf, der noch nicht veröffentlicht ist.');
  return {zeit:new Date().toISOString(),befunde,offen:befunde.filter(item=>!item.ok).length};
}
