// Übergabe- und Rückgabeprotokoll (Gesamtauftrag vom 26.12.2026): gemeinsame Regeln für Panel, Vor-Ort-App, Kundenzugang, PDF und Server.
import {packages} from './catalog.mjs';
import {lineIncluded} from './assessment.mjs';

export const schluesselWege={person:'Übergabe an eine benannte Person',deposit:'Schlüssel an einem vereinbarten Ort hinterlegen',vehicle:'Schlüssel im verschlossenen Fahrzeug belassen'};

// ---- Leistungen, immer ohne Preise ----
export const leistungsArten={paket:'Paket',enthalten:'Enthalten',zusatz:'Zusatz',abholung:'Service',offen:'Noch nicht vereinbart'};
const nurNachPruefung=/nicht in der summe|preis nach prüfung/i;
/** Leistungen des Auftrags für den Anfang des Protokolls. Es zählt das Angebot, davor die Kalkulation. Ein Nachtrag, den der Kunde noch nicht bestätigt hat, steht nicht dabei. */
export function protokollLeistungen(order){
  const lines=(order?.offer?.lines?.length?order.offer.lines:order?.assessment?.lines)??[];
  return lines.map((line,index)=>{
    const art=line.kind==='package'?'paket':line.kind==='pickup'?'abholung':lineIncluded(line)?'enthalten':!line.amountCents&&nurNachPruefung.test(line.description??'')?'offen':'zusatz';
    const umfang=art==='paket'?packages.find(p=>p.id===line.catalogId)?.items??[]:[];
    return {id:String(line.id??index),name:String(line.title??'Leistung'),art,...(umfang.length?{umfang:[...umfang]}:{})};
  });
}
/** Haken „ausgeführt“ im Rückgabeprotokoll. Offene Partnerleistungen lassen sich nicht abhaken. */
export function leistungenAbhaken(leistungen,erledigt){
  const ids=new Set(Array.isArray(erledigt)?erledigt.map(String):[]);
  return leistungen.map(leistung=>leistung.art==='offen'?leistung:{...leistung,erledigt:ids.has(leistung.id)});
}
const partnerArbeiten=/dellen|hagel|folier|lackier|smart[ -]?repair|scheinwerfer/i;
/** Gehört eine Partnerleistung zum Auftrag? Dann fährt das Auto zusätzlich zum Dienstleister. */
export function partnerleistungGewuenscht(order){
  const s=order?.source??{},liste=value=>Array.isArray(value)?value.filter(item=>typeof item==='string'):[];
  if(s.requestKind==='rundum-service')return true;
  const notiert=/^Partnerleistungen auf Anfrage: (.+)$/m.exec(s.note??'')?.[1]??'';
  return [...liste(s.extras),...liste(s.offeneExtras),notiert,...protokollLeistungen(order).filter(l=>l.art!=='paket').map(l=>l.name)].some(name=>partnerArbeiten.test(name));
}
/** Hinweis im Kundenzugang vor der Abholung. */
export function tankHinweis(partner){
  return 'Bitte sorge vor der Abholung für genug Kraftstoff oder Ladung. '+(partner?'Wir fahren dein Auto zu uns und für die Partnerleistung auch zum Partnerbetrieb.':'Wir fahren dein Auto zu uns und wieder zurück.');
}

// ---- Lackschichtdicke: sechs Bauteile, je ein Durchschnittswert in µm ----
export const paintParts=['Front','Seite rechts','Seite links','Heck','Dach','Motorhaube'];
export const PAINT_THIN=80,PAINT_THICK=250;
export function paintFinding(value){
  if(value===null||value===undefined||value==='')return '';
  const number=Number(value);
  return !Number.isFinite(number)?'':number<PAINT_THIN?'duenn':number>PAINT_THICK?'dick':'';
}
export const paintChoices={
  duenn:{titel:'Zu wenig Lack',hinweis:'Unter 80 µm ist der Klarlack dünn. Kräftiges Polieren kann ihn beschädigen.',wahl:['Nur leicht und begrenzt polieren','Dieses Bauteil nicht polieren','Nur reinigen und schützen','Erst vom Lackierer prüfen lassen']},
  dick:{titel:'Zu viel Lack',hinweis:'Über 250 µm spricht oft für eine Nachlackierung.',wahl:['Vorsichtig polieren, vorher eine Stelle testen','Dieses Bauteil nicht polieren','Vorgeschichte mit dem Kunden klären','Erst vom Lackierer prüfen lassen']}
};

// ---- Kontaktlose Übergabe ----
/** Gültige Unterschrift des Kunden vorab im Kundenzugang: kontaktlos, Schlüssel geregelt, und nur der Betrieb füllt das Protokoll aus. Sonst null. */
export function vorabUnterschrift(order,kind){
  const plan=order?.handover?.[kind];
  return plan?.mode==='contactless'&&plan.operatorOnlyProtocol===true&&plan.signature&&plan.snapshotHash&&plan.at?plan:null;
}

// ---- Bestätigungspunkte vor der Unterschrift ----
// Entwurf nach § 640 und § 634a BGB sowie § 309 Nr. 8 und Nr. 12 BGB: Nichts hier nimmt dem Kunden Rechte.
// Kunden sehen die Punkte erst, wenn Lars sie unter „Einstellungen → Rechtliches → Vertragstexte“ freigegeben hat. Jede Änderung ist wieder ein Entwurf.
export const protokollPunkteArten={intake:'Annahme',return:'Rückgabe',kontaktlos:'Kontaktlose Übergabe'};
const punkteEntwurf={
  intake:['Ich habe den Zustand meines Fahrzeugs in diesem Protokoll gesehen. Was mir noch aufgefallen ist, steht im Protokoll.','Ich habe die Leistungen oben geprüft. Zusätzliche Leistungen gibt es nur, wenn ich vorher zugestimmt habe.','Die Fotos und Angaben gehören zu diesem Protokoll.','Meine gesetzlichen Rechte bleiben unverändert.'],
  return:['Ich habe mein Fahrzeug bei der Rückgabe angesehen.','Ich habe die ausgeführten Leistungen mit der Liste oben verglichen.','Sichtbare Mängel, die mir jetzt auffallen, sage ich sofort. Sie werden in dieses Protokoll eingetragen. Meine Rechte wegen dieser Mängel behalte ich.','Die Fotos und Angaben gehören zu diesem Protokoll.','Für versteckte oder später entdeckte Schäden gelten die gesetzlichen Rechte. Meine Unterschrift schränkt sie nicht ein.'],
  kontaktlos:['Ich erhalte das ausgefüllte Protokoll mit Fotos in meinem Kundenzugang. Wenn etwas nicht stimmt, melde ich mich.','Meine gesetzlichen Rechte bleiben unverändert.']
};
const punkteArten=['intake','return','kontaktlos'];
/** Gespeicherte Einstellung als vollständiger Stand. Ohne Einstellung gilt der eingebaute Entwurf. */
export function protokollPunkteStand(wert){
  const stand={status:wert?.status==='freigegeben'?'freigegeben':'entwurf',version:Number.isSafeInteger(wert?.version)?wert.version:0,geaendertAm:wert?.geaendertAm??null,freigegebenAm:wert?.freigegebenAm??null};
  for(const art of punkteArten)stand[art]=Array.isArray(wert?.[art])&&wert[art].length?wert[art].filter(punkt=>typeof punkt==='string'):[...punkteEntwurf[art]];
  return stand;
}
/** Nur freigegebene Punkte, sonst null. */
export function freigegebenePunkte(wert,art){
  const stand=protokollPunkteStand(wert);
  return stand.status==='freigegeben'?{version:stand.version,punkte:stand[art]}:null;
}
const nimmtRechte=/(?:verzicht\w*|ausgeschlossen|ausschluss|(?:keine?n?|ohne)\s+(?:ansprüche|anspruch|reklamation\w*|haftung|gewähr\w*|nachbesserung|rechte|mängelrechte)|nicht\s+(?:mehr\s+)?(?:reklamier\w*|geltend)|akzeptiere\s+alle\s+mängel)/i;
/** Prüft eingegebene Punkte und liefert die neue Einstellung oder null, wenn sich nichts ändert. */
export function neueProtokollPunkte(alt,input,now){
  const fehler=message=>{throw Object.assign(new Error(message),{status:400});},vorher=protokollPunkteStand(alt),neu={};
  for(const art of punkteArten){
    neu[art]=input[art]===undefined?vorher[art]:String(input[art]).split('\n').map(zeile=>zeile.replace(/^[\s•*-]+/,'').trim()).filter(Boolean);
    if(!neu[art].length||neu[art].length>12)fehler('Bestätigungspunkte „'+protokollPunkteArten[art]+'“: bitte 1 bis 12 Zeilen eintragen.');
    if(neu[art].some(punkt=>punkt.length>600))fehler('Bestätigungspunkte „'+protokollPunkteArten[art]+'“: höchstens 600 Zeichen je Zeile.');
    const unzulaessig=input.freigeben===true&&neu[art].find(punkt=>nimmtRechte.test(punkt)&&!/\bnicht\s+(?:ausgeschlossen|eingeschränkt)/i.test(punkt));
    if(unzulaessig)fehler('Nicht freigegeben: „'+unzulaessig+'“ nimmt dem Kunden Rechte und wäre wohl unwirksam (§ 309 BGB). Bitte anders formulieren.');
  }
  const geaendert=punkteArten.some(art=>JSON.stringify(neu[art])!==JSON.stringify(vorher[art])),status=input.freigeben===true?'freigegeben':'entwurf';
  if(!geaendert&&status===vorher.status)return null;
  return {...neu,status,version:geaendert||!vorher.version?vorher.version+1:vorher.version,geaendertAm:geaendert||!vorher.geaendertAm?now:vorher.geaendertAm,freigegebenAm:status==='freigegeben'?now:null};
}
