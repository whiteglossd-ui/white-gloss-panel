// Kundenanfrage als Tabelle (Gesamtauftrag vom 26.12.2026): liest die Angaben aus dem Auftrag und aus den festen Zeilen, die der
// Konfigurator der Webseite schreibt (`anfrageText` in src/lib/konfigurator.model.ts). Reine Anzeige: Hier wird nichts gerechnet und nichts geändert.
// Läuft im Browser und auf dem Server. Eingaben sind untrusted, das Escapen macht die Oberfläche.

import {lineIncluded} from './assessment.mjs';

const ZUSTAND=['Innenraum','Sitzbezug','Sitze','Tierhaare','Geruch','Dachhimmel','Außen','Lack'];
const txt=value=>String(value??'').trim();
const teile=(value,trenner)=>txt(value).split(trenner).map(item=>item.trim()).filter(Boolean);

/** „Innenraum Leicht, Lack Gut erhalten“ → [['Innenraum','Leicht'],['Lack','Gut erhalten']]. Ein Komma in einer Antwort bleibt bei ihrer Angabe. */
function zustandAus(value){
  const liste=[];
  for(const stueck of teile(value,', ')){
    const name=ZUSTAND.find(item=>stueck===item||stueck.startsWith(item+' '));
    if(name)liste.push([name,stueck.slice(name.length).trim()]);
    else if(liste.length)liste[liste.length-1][1]+=', '+stueck;
    else liste.push(['',stueck]);
  }
  return liste;
}
const ANHANG=/^(?:Fotos: \d+ hochgeladen \(nicht öffentlich verlinkt\)|Abholung auf Anfrage – Preis nicht im gespeicherten Gesamtbetrag\.|\s*)$/;
const BETRAG=/^(.*?)\s+((?:ab |Richtwert )?[−-]?\d{1,3}(?:\.\d{3})*(?:,\d{2})?\s€|inklusive|ohne Aufpreis|kostenlos|nach Prüfung|im Höchstbetrag|Preis nach Begutachtung)$/;
/** Cent aus „ab 1.199 €“. Ohne Betrag null. */
export function centAusText(value){
  const treffer=/([−-]?)(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{2}))?\s€/.exec(txt(value));if(!treffer)return null;
  const cent=Number(treffer[2].replaceAll('.',''))*100+Number(treffer[3]??0);return treffer[1]?-cent:cent;
}
function leistungenAus(value){
  return teile(value,'; ').map((stueck,index)=>{
    const treffer=BETRAG.exec(stueck),name=treffer?treffer[1]:stueck,preis=treffer?treffer[2]:'';
    const enthalten=['inklusive','ohne Aufpreis'].includes(preis);
    return {name,preis:enthalten?'':preis,cent:centAusText(preis),art:index===0?'paket':enthalten?'enthalten':preis&&centAusText(preis)===null?'offen':'zusatz'};
  });
}
/** Zeilen der Konfigurator-Anfrage. Ohne diese Zeilen null. Alles nach „Nachricht:“ stammt vom Kunden und zählt nie als Angabe. */
export function leseKonfigurator(note){
  const zeilen=String(note??'').split('\n');if(zeilen[0]!=='Anfrage aus dem Preis-Konfigurator')return null;
  const ab=zeilen.findIndex(zeile=>zeile.startsWith('Nachricht: ')),kopf=ab<0?zeilen:zeilen.slice(0,ab);
  const feld=name=>kopf.find(zeile=>zeile.startsWith(name+': '))?.slice(name.length+2).trim()??'';
  const auto=/^(.*), Baujahr (\d{4}), (.+)$/.exec(feld('Fahrzeug')),variante=feld('Ausführung'),paket=/^(.*?)(?: \((empfohlen)(?: war (.+))?\))?$/.exec(feld('Paket'));
  const holen=feld('Hol- und Bringservice');
  // Die Webseite hängt an die Nachricht feste Zeilen an. Sie stammen nicht vom Kunden und stehen in der Tabelle an eigener Stelle.
  const nachricht=ab<0?[]:zeilen.slice(ab);while(nachricht.length>1&&ANHANG.test(nachricht.at(-1)))nachricht.pop();
  return {
    fahrzeug:auto?auto[1]:feld('Fahrzeug'),baujahr:auto?.[2]??'',groesse:auto?.[3]??'',
    variante:variante.startsWith('nicht angegeben')?'':variante,varianteOffen:variante.startsWith('nicht angegeben')?(/\((.+)\)/.exec(variante)?.[1]??'offen'):'',
    zustand:zustandAus(feld('Zustand')),ziel:feld('Ziel'),
    paket:paket?.[1]??'',empfohlen:paket?.[2]?!paket[3]:false,empfohlenWar:paket?.[3]??'',
    preis:feld('Preis laut Konfigurator'),rueckruf:kopf.some(zeile=>zeile.startsWith('Bitte zurückrufen')),
    leistungen:leistungenAus(feld('Leistungen')),abgewaehlt:teile(feld('Vom Kunden abgewählt'),', '),partner:teile(feld('Partnerleistungen auf Anfrage'),', '),
    holen,bringen:feld('Selbst bringen'),nachricht:nachricht.join('\n').slice('Nachricht: '.length).trim(),
  };
}
const jahrAus=value=>/\b(?:Baujahr|BJ|EZ)[ :.]*(?:\d{2}[./])?((?:19|20)\d{2})\b/i.exec(txt(value))?.[1]??'';
const OFFEN=['Preise prüfen','Angebot offen','Angenommen','Termin verbindlich'];

/**
 * Angaben für die Tabelle „Kundenanfrage“. `fotos`: Anzahl gespeicherter Anfragefotos, null = noch nicht geladen.
 * `fehlt` nennt nur, was für den nächsten Schritt wirklich gebraucht wird, und nur solange der Auftrag offen ist.
 */
export function anfrageAngaben(order,{fotos=null,abholung=false,anzeigePaket=''}={}){
  const s=order.source??{},k=s.requestKind==='konfigurator'?leseKonfigurator(s.note):null;
  const fahrzeug=k?.fahrzeug||txt(s.vehicle)||[s.vehicleMake,s.vehicleModel].map(txt).filter(Boolean).join(' ');
  const angaben={
    konfigurator:Boolean(k),fahrzeug,kennzeichen:txt(s.plate),baujahr:k?.baujahr||jahrAus(s.vehicle)||jahrAus(s.note),
    variante:k?.variante??'',varianteOffen:k?.varianteOffen??'',groesse:txt(s.vehicleClass)||k?.groesse||'',
    zustand:k?.zustand??[],ziel:k?.ziel??'',paket:anzeigePaket||txt(s.package),empfohlen:k?.empfohlen??false,empfohlenWar:k?.empfohlenWar??'',
    preis:k?.preis??'',rueckruf:k?.rueckruf??false,partner:k?.partner??[],abgewaehlt:k?.abgewaehlt??[],
    abholung:abholung||Boolean(k?.holen),abholHinweis:k?.holen??'',bringen:k?.bringen??'',
    hinweis:k?k.nachricht:txt(s.note),name:txt(s.name),telefon:txt(s.phone),email:txt(s.email),
    termin:txt(s.desiredDate),fehlt:[],
  };
  if(!OFFEN.includes(order.status))return angaben;
  const fehlt=(feld,text)=>angaben.fehlt.push({feld,text});
  if(!fahrzeug)fehlt('fahrzeug','Fahrzeug');
  if(angaben.varianteOffen)fehlt('variante','Variante');
  if(!angaben.baujahr)fehlt('baujahr','Baujahr');
  if(!angaben.paket&&!(s.requestedServices??[]).length&&!(s.extras??[]).length&&!order.assessment)fehlt('paket','Leistung');
  if(!angaben.telefon&&!angaben.email)fehlt('kontakt','Telefon oder E-Mail');
  if(!order.appointment&&!angaben.termin)fehlt('termin','Wunschtermin');
  if(angaben.abholung&&!txt(order.appointment?.location)&&!txt(s.address))fehlt('uebergabe','Abholadresse');
  if(fotos===0)fehlt('fotos','Fotos');
  // Das Kennzeichen braucht erst das Annahmeprotokoll, vorher wäre es nur Lärm.
  if(!angaben.kennzeichen&&order.status==='Termin verbindlich'&&!order.intake)fehlt('fahrzeug','Kennzeichen');
  return angaben;
}

const ausZeile=line=>{
  const enthalten=lineIncluded(line);
  const offen=line.priceOpen===true||line.kind==='extra'&&line.amountCents===0&&!enthalten;
  return {name:txt(line.title)||'Leistung',hinweis:txt(line.description),art:line.kind==='package'?'paket':line.kind==='pickup'?'abholung':enthalten?'enthalten':'zusatz',cent:offen||enthalten?null:line.amountCents,preis:'',offen};
};
/**
 * Leistungen mit enthalten, Zusatz, Preis und Gesamtpreis. Reihenfolge der Quellen: freigegebenes Angebot, gespeicherter Entwurf, Anfrage.
 * `gesamtCent` ist nur gesetzt, wenn der Betrag feststeht. Sonst sagt `gesamtText`, warum nicht.
 */
export function leistungsUebersicht(order){
  const s=order.source??{},quelle=order.offer?.lines?order.offer:order.assessment?.lines?order.assessment:null;
  if(quelle){
    const zeilen=quelle.lines.map(ausZeile),offen=zeilen.some(zeile=>zeile.offen);
    return {herkunft:order.offer?.lines?(order.acceptance?'Angenommenes Angebot':'Freigegebenes Angebot'):'Gespeicherter Entwurf',zeilen,rabattCent:quelle.discountCents??0,gesamtCent:quelle.totalCents,gesamtText:offen?'Einzelne Preise sind noch offen':'',partner:[]};
  }
  const k=s.requestKind==='konfigurator'?leseKonfigurator(s.note):null;
  if(k?.leistungen.length){
    const zeilen=k.leistungen.map(zeile=>({name:zeile.name,hinweis:'',art:zeile.art,cent:zeile.cent,preis:zeile.preis,offen:zeile.art==='offen'||k.rueckruf}));
    if(k.holen)zeilen.push({name:'Hol- und Bringservice',hinweis:k.holen.replace(/ \(kostenlos\)$/,'').replace(/, Preis nach Entfernung.*$/,''),art:'abholung',cent:null,preis:/kostenlos/.test(k.holen)?'kostenlos':'nach Entfernung',offen:!/kostenlos/.test(k.holen)});
    return {herkunft:'Laut Konfigurator',zeilen,rabattCent:0,gesamtCent:s.amountCents>0?s.amountCents:null,gesamtText:k.preis,partner:k.partner};
  }
  const namen=[...new Set([txt(s.package),...(Array.isArray(s.requestedServices)?s.requestedServices:[]),...(Array.isArray(s.extras)?s.extras:[])].map(txt).filter(Boolean))];
  return {herkunft:'Laut Anfrage',zeilen:namen.map((name,index)=>({name,hinweis:'',art:index===0&&s.package?'paket':'zusatz',cent:null,preis:'',offen:true})),rabattCent:0,gesamtCent:s.amountCents>0?s.amountCents:null,gesamtText:s.amountCents>0?'':'Noch zu prüfen',partner:[]};
}
