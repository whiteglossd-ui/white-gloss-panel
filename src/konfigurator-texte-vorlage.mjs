// Etappe 7T (Gegenprüfung Grok, 22.12.2026): Texte, FAQ und SEO für /konfigurator aus dem Textpaket
// (Webseite PR #125, docs/konfigurator-texte-seo-testpaket.md) als ENTWÜRFE im Panel. Nichts davon ist live:
// Lars prüft im Panel, setzt auf aktiv und veröffentlicht. Erst dann trägt die Fassung die Texte zur Webseite.
// Preise stehen nie im Text (Faktenwächter). Statt „169 €“ steht ein Platzhalter {preis:classic}; die Webseite setzt den
// Grundpreis aus derselben veröffentlichten Fassung ein. So gibt es nur eine Preisquelle.
// Abweichungen zum Textpaket (bewusst): Schritte auf den heutigen Ablauf (Zustand, Leistungen, Übersicht) verteilt;
// Seit 24.12.2026 wieder mit Paketen: Auto, Zustand, dann Paket mit Empfehlung (Lars, 02:00 Uhr).
// Paketauswahl, Express, Hol- und Bringservice und „So funktioniert der Preisrechner“ stehen in konfigurator-fragen.mjs (aktiv wie auf der Webseite).
// FAQ „Gelten 169 €, 379 € und 899 € schon auf der Live-Seite?“ fehlt, weil sie nur bis zum Livegang gilt und Preise nennt.

/** Schlüssel, die die Webseite kennt (`konfigurator:<schlüssel>`). */
export const KONFIGURATOR_TEXT_PATTERN=/^(?:seite:(?:h1|intro)|seo:(?:titel|beschreibung)|abschnitt:(?:fahrzeug|innen|aussen|lack|leistungen|uebergabe|uebersicht|preisrechner|anfrage):(?:text|tipp)|abschnitt:(?:paketwahl|aufpreis):(?:titel|text)|abschnitt:paketwahl:preis|abschnitt:express:(?:titel|text|tipp|stark|whatsapp))$/;
/** Diese Abschnitte kennt die Webseite erst seit v5. */
export const NUR_V5=/^abschnitt:(?:preisrechner|paketwahl|express):/;
/** Diese Schlüssel kennt die Webseite erst seit v6. */
export const NUR_V6=/^(?:abschnitt:aufpreis:|abschnitt:paketwahl:preis$|option:material:(?:gemischt|weiss_nicht)$|option:geruch:leicht$)/;
export const KONFIGURATOR_PREFIX='konfigurator:';
/** Seite /konfigurator im Datenkern (Art „seite“): trägt SEO-Titel und -Beschreibung; FAQ zeigt mit „shown_on“ darauf. */
export const KONFIGURATOR_PAGE_PATH='/konfigurator';
export const KONFIGURATOR_PAGE_ID='konfigurator-seite';

const ORTE='Horb am Neckar, Vöhringen, Sulz am Neckar, Schopfloch, Dornstetten, Empfingen, Freudenstadt, Loßburg und Alpirsbach';
const LEASING_GRENZE='Auch nach der Aufbereitung kann bei der Leasingrückgabe eine Nachzahlung anfallen.';

/** @type {readonly (readonly [string,string,string])[]} Schlüssel, Titel im Panel, Text */
const TEXTE=[
  ['seite:h1','Seite: Überschrift','Fahrzeugaufbereitung in Horb und Loßburg konfigurieren'],
  ['seite:intro','Seite: Einleitung',`Sag uns zuerst, welches Auto du fährst und in welchem Zustand es ist. Danach empfehlen wir dir ein Paket und zeigen dir den Gesamtpreis. Ab dem Paket Signature holen wir dein Auto kostenlos ab in ${ORTE}. Die Anfrage ist unverbindlich.`],
  ['abschnitt:fahrzeug:text','Fahrzeug: Erklärung','Wähl dein Fahrzeug. Die Größe bestimmt, wie viel Fläche wir bearbeiten, und damit den Paketpreis.'],
  ['abschnitt:fahrzeug:tipp','Fahrzeug: Tipp','Oldtimer, Luxusautos und Luxus-Sportwagen bekommen hier keinen Festpreis. Wir begutachten sie persönlich und nennen den Preis danach.'],
  ['abschnitt:innen:text','Innenraum: Erklärung','Wähl den Innenraum so, wie er ist. Davon hängt ab, wie viel Arbeit in Sitzen, Böden und Geruch steckt.'],
  ['abschnitt:innen:tipp','Innenraum: Tipp','„Stark“ ist ein Richtwert, kein Festpreis. Im Zweifel die ehrlichere Stufe.'],
  ['abschnitt:aussen:text','Außen: Erklärung','Hier zählt, wie das Auto von außen genutzt ist: Schmutz, Flugrost, Felgen, der ganz normale Alltag.'],
  ['abschnitt:lack:text','Lack: Erklärung','Sag uns, ob der Lack noch klar ist oder stumpf und zerkratzt wirkt. Wie weit eine Politur trägt, prüfen wir am Auto.'],
  ['abschnitt:lack:tipp','Lack: Tipp','Tiefe Kratzer lassen sich nicht wegpolieren. Ist die Lackschicht zu dünn, ist eine Politur nur begrenzt möglich.'],
  ['abschnitt:leistungen:text','Leistungen: Erklärung','Was dein Auto nach deinen Angaben zusätzlich braucht, ist beim Paket schon dabei und begründet. Du kannst es abwählen und weitere Leistungen dazunehmen.'],
  ['abschnitt:leistungen:tipp','Leistungen: Tipp','Unsicher? Lass die Zusatzleistung weg. Die Anfrage geht auch ohne sie raus.'],
  ['abschnitt:uebergabe:text','Übergabe: Erklärung',`Ab dem Paket Signature holen wir dein Auto in ${ORTE} kostenlos ab und bringen es zurück. Außerhalb dieser Orte nennen wir den Preis nach deiner Adresse, bevor du zusagst. Classic und Express bringst du zu uns.`],
  ['abschnitt:uebergabe:tipp','Übergabe: Tipp','Abholung ist kein Wochenendtermin. Werkstatt ab 1. Januar 2027: Hauptstraße 45, 72290 Loßburg. Büro und Annahme: Horb, Arnistal 27.'],
  ['abschnitt:uebersicht:text','Übersicht: Erklärung','Du siehst dein Paket, die Zusätze für den Zustand und deine Sonderleistungen. Was im Paket enthalten ist, berechnen wir nicht noch einmal. Das ist die Grundlage der Anfrage, noch kein Auftrag.'],
  ['abschnitt:uebersicht:tipp','Übersicht: Tipp',`Der Preis gilt, wenn deine Angaben zum Zustand stimmen. Steht „Richtwert“, nennen wir den Endpreis nach der Prüfung. ${LEASING_GRENZE}`],
  ['abschnitt:anfrage:text','Anfrage: Erklärung','Schick die Anfrage ohne Kundenlogin. Du bekommst zuerst die E-Mail-Bestätigung. Ein Konto brauchst du dafür nicht. Ein Wunschtermin ist noch kein Termin.'],
  ['abschnitt:anfrage:tipp','Anfrage: Tipp','Keine Wochenendtermine. Fotos kannst du ergänzen, wenn der Zugang aus der Bestätigungsmail da ist.'],
];

/** @type {readonly (readonly [string,string,string])[]} Kennung, Frage, Antwort */
const FAQ=[
  ['konfigurator-preise','Was kostet die Fahrzeugaufbereitung im Konfigurator?','Classic ab {preis:classic}, Signature ab {preis:signature}, Ceramic ab {preis:ceramic}, Ceramic High End ab {preis:high_end}. Für die Leasingrückgabe empfehlen wir Signature. Größe, Zustand und gewählte Zusätze kommen dazu. Den verbindlichen Preis bestätigen wir vor Beginn.'],
  ['konfigurator-keramik','Was kostet die Keramikversiegelung?','White-Gloss Ceramic beginnt ab {preis:ceramic}, Ceramic High End ab {preis:high_end}. Die 2-Stufen-Politur gehört bei beiden dazu. In der Klasse Van-Transporter gilt bei leichtem und mittlerem Zustand ein Festpreis. Nur bei starkem Zustand nennen wir den Preis nach der Prüfung.'],
  ['konfigurator-leasing','Was kostet die Aufbereitung zur Leasingrückgabe?',`Für die Leasingrückgabe empfehlen wir das Paket Signature ab {preis:signature}, mit Tiefenreinigung, Politur und Wachs. Wir prüfen, welche Arbeit sich vor der Rückgabe lohnt. ${LEASING_GRENZE} Was der Leasinggeber berechnet, entscheiden wir nicht.`],
  ['konfigurator-abholung','Wo ist der Hol- und Bringservice kostenlos?',`Ab dem Paket Signature in ${ORTE}. Außerhalb dieser Orte nennen wir den Preis nach deiner Adresse, bevor du zusagst. Classic und Express bringst du zu uns.`],
  ['konfigurator-annahme','Wo nehmt ihr das Auto an?','Büro und Annahme bleiben in Horb, Arnistal 27, 72160 Horb am Neckar. Die Werkstatt ist ab dem 1. Januar 2027 in der Hauptstraße 45, 72290 Loßburg. Dort nimmst du das Auto nach bestätigtem Termin in der Tiefgarage unter dem Kasino an.'],
  ['konfigurator-termine','Welche Termine sind möglich?','Montag bis Freitag. Keine Wochenendtermine. Was du im Konfigurator angibst, ist ein Wunsch. Den Termin bestätigen wir persönlich.'],
  ['konfigurator-festpreis','Ist die Summe im Konfigurator ein Festpreis?','Der Preis gilt, wenn deine Angaben zum Zustand stimmen. Steht eine Auswahl auf „stark“, ist er ein Richtwert. Den verbindlichen Preis bestätigen wir nach der Prüfung, vor Beginn der Arbeit.'],
  ['konfigurator-kein-festpreis','Wann gibt es keinen Festpreis?','Bei Oldtimern, Luxusautos und Luxus-Sportwagen, bei katastrophalem Zustand und in der Klasse Van-Transporter mit Ceramic oder Ceramic High End in starkem Zustand. Dann begutachten wir das Auto persönlich und nennen dir den Preis.'],
  ['konfigurator-konto','Muss ich ein Kundenkonto haben, bevor ich anfrage?','Nein. Die Anfrage geht ohne Login raus. Die E-Mail-Bestätigung kommt vor dem Kundenlogin. Neue Kunden bekommen den Zugang zur Passwortvergabe mit dieser Mail, nicht davor.'],
];

/**
 * Frühere Fassungen der Entwürfe: bis 23.12.2026 und der Ratgeber ohne Pakete vom 23.12.2026. seedKonfiguratorTexte tauscht sie aus, aber nur,
 * solange der Entwurf unberührt ist. @type {readonly (readonly ['dk_contents'|'dk_faq',string,string])[]} Tabelle, Kennung, alter Text
 */
export const KONFIGURATOR_TEXTE_FRUEHER=[
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:uebergabe:text',`In ${ORTE} holen wir das Auto kostenlos ab und bringen es zurück. Außerhalb dieser Orte nennen wir den Preis nach deiner Adresse, bevor du zusagst.`],
  ['dk_faq','konfigurator-abholung',`In ${ORTE}. Außerhalb dieser Orte nennen wir den Preis nach deiner Adresse, bevor du zusagst.`],
  ['dk_contents',KONFIGURATOR_PREFIX+'seite:intro',`Beschreib zuerst dein Auto und seinen Zustand. Daraus entsteht der Grundpreis. Danach sagst du, was du erreichen möchtest, und wählst die Arbeiten selbst aus. Kostenlos abholen und bringen wir in ${ORTE}. Die Anfrage ist unverbindlich.`],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:fahrzeug:text','Wähl dein Fahrzeug. Größe und Aufbau bestimmen, wie viel Fläche wir bearbeiten, und damit den Grundpreis.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:fahrzeug:tipp','Luxus- und Sammlerfahrzeuge bekommen hier keinen Festpreis. Dafür schauen wir uns das Auto an und nennen den Preis danach.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:lack:tipp','„Stark“ bleibt ein Richtwert. Beim Transporter mit Keramikversiegelung und starkem Lack gibt es keinen Festpreis.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:leistungen:text','Ergänze nur, was du wirklich willst. Nichts ist vorausgewählt. Was sich nicht lohnt, sagen wir dir vor der Zusage.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:uebersicht:text','Du siehst den Grundpreis nach Zustand, deine gewählten Arbeiten und den Betrag in vollen Euro. Das ist die Grundlage der Anfrage, noch kein Auftrag.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:uebersicht:tipp',`Steht „Richtwert“, ist die Zahl eine Orientierung. Luxusfahrzeuge sowie Transporter mit Keramikversiegelung und starkem Lack haben keinen Festpreis. ${LEASING_GRENZE}`],
  ['dk_faq','konfigurator-preise','Das hängt von Fahrzeug, Zustand und deiner Auswahl ab. Der Konfigurator rechnet den Betrag mit jeder Antwort neu und zeigt ihn in ganzen Euro. Den verbindlichen Preis bestätigen wir vor Beginn.'],
  ['dk_faq','konfigurator-keramik','Wähl im Konfigurator die Keramikversiegelung. Die mehrstufige Politur gehört dazu, den Betrag siehst du sofort. Bei einem Transporter mit starkem Lack gibt es keinen Festpreis.'],
  ['dk_faq','konfigurator-leasing',`Wähl im Konfigurator die Leasingrückgabe, dann siehst du den Betrag für dein Fahrzeug. Wir prüfen, welche Arbeit sich vor der Rückgabe lohnt. ${LEASING_GRENZE} Was der Leasinggeber berechnet, entscheiden wir nicht.`],
  ['dk_faq','konfigurator-festpreis','Nicht, wenn eine Auswahl auf „stark“ steht oder etwas erst nach der Prüfung einen Preis bekommt. „Stark“ zeigen wir als Richtwert. Den verbindlichen Preis bestätigen wir nach der Prüfung, vor Beginn der Arbeit.'],
  ['dk_faq','konfigurator-kein-festpreis','Bei Luxus- und Sammlerfahrzeugen. Außerdem beim Transporter mit Keramikversiegelung und starkem Lack. Dann nennen wir dir den Preis nach der Prüfung.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'seite:intro',`Die Fahrzeugaufbereitung in Horb, Loßburg und Freudenstadt stellst du im Konfigurator zusammen. Classic beginnt ab {preis:classic}, Signature ab {preis:signature}, Ceramic ab {preis:ceramic} inklusive mehrstufiger Politur. Die Leasingrückgabe beginnt ab {preis:leasing}. ${LEASING_GRENZE} Kostenlos abholen und bringen wir in ${ORTE}. Die Anfrage ist unverbindlich.`],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:fahrzeug:text','Wähl dein Fahrzeug. Classic startet ab {preis:classic}, Signature ab {preis:signature}, Ceramic ab {preis:ceramic}. Bei Ceramic ist die mehrstufige Politur enthalten. Für die Leasingrückgabe liegt der Einstieg bei {preis:leasing}.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:lack:tipp','„Stark“ bleibt ein Richtwert. Transporter, Ceramic und starker Lack zusammen: kein Festpreis.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:uebersicht:text','Du siehst Paket, Zustand und den Betrag in vollen Euro. Das ist die Grundlage der Anfrage, noch kein Auftrag.'],
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:uebersicht:tipp',`Steht „Richtwert“, ist die Zahl eine Orientierung. Luxus sowie Transporter mit Ceramic und starkem Zustand haben keinen Festpreis. ${LEASING_GRENZE}`],
  ['dk_faq','konfigurator-preise','Classic ab {preis:classic}, Signature ab {preis:signature}, Ceramic ab {preis:ceramic}. Der Betrag im Konfigurator ist eine ganze Euro-Zahl. Den verbindlichen Preis bestätigen wir vor Beginn.'],
  ['dk_faq','konfigurator-keramik','White-Gloss Ceramic beginnt ab {preis:ceramic}, mehrstufige Politur inklusive. Bei einem Transporter mit starkem Lack gibt es keinen Festpreis.'],
  ['dk_faq','konfigurator-leasing',`Der Einstieg liegt bei {preis:leasing}. Wir prüfen, welche Arbeit sich vor der Rückgabe lohnt. ${LEASING_GRENZE} Was der Leasinggeber berechnet, entscheiden wir nicht.`],
  ['dk_faq','konfigurator-festpreis','Nur wenn weder Luxus noch die Kombination Transporter, Ceramic und stark vorliegt und keine Auswahl auf „stark“ steht. „Stark“ zeigen wir als Richtwert. Den verbindlichen Preis bestätigen wir nach der Prüfung, vor Beginn der Arbeit.'],
  ['dk_faq','konfigurator-kein-festpreis','Bei Luxus- und Sammlerfahrzeugen. Außerdem bei Transporter zusammen mit Ceramic und starkem Zustand. Dann nennen wir dir den Preis nach der Prüfung.'],
  // Bis 24.12.2026, vor den einheitlichen Klassennamen „Kompakt“, „SUV-Limousine“ und „Van-Transporter“ (Lars, 17:11 Uhr).
  ['dk_contents',KONFIGURATOR_PREFIX+'abschnitt:fahrzeug:tipp','Oldtimer und Luxusfahrzeuge bekommen hier keinen Festpreis. Wir begutachten sie persönlich und nennen den Preis danach.'],
  ['dk_faq','konfigurator-keramik','White-Gloss Ceramic beginnt ab {preis:ceramic}, Ceramic High End ab {preis:high_end}. Die 2-Stufen-Politur gehört bei beiden dazu. Bei einem Transporter in starkem Zustand nennen wir den Preis nach der Prüfung.'],
  ['dk_faq','konfigurator-kein-festpreis','Bei Oldtimern und Luxusfahrzeugen, bei katastrophalem Zustand und beim Transporter mit Ceramic oder Ceramic High End in starkem Zustand. Dann begutachten wir das Auto persönlich und nennen dir den Preis.'],
];

/** Startwerte als Entwurf. Nie aktiv, nie veröffentlicht ohne Lars. */
export function konfiguratorTexteVorlage(){
  /** @type {{table:string,values:Record<string,any>}[]} */
  const rows=[];
  // SEO aus dem Textpaket (Abschnitt 3): Titel und Beschreibung. Schema „WebPage“: Das FAQPage-Markup baut die Webseite aus
  // den veröffentlichten FAQ (sonst müssten Seite und erste FAQ gleichzeitig aktiv werden). Kein Review- oder Sterne-Markup.
  rows.push({table:'dk_contents',values:{id:KONFIGURATOR_PAGE_ID,kind:'seite',title:'Konfigurator',body:'Seite /konfigurator der Webseite. Titel und Beschreibung unten sind die SEO-Angaben.',
    media_ids:'[]',sort_order:490,path:KONFIGURATOR_PAGE_PATH,seo_title:'Fahrzeugaufbereitung Horb ab {preis:classic}',
    seo_description:'Fahrzeugaufbereitung Horb, Loßburg, Freudenstadt: Keramikversiegelung ab {preis:ceramic}, Leasingrückgabe und Hol- und Bringservice. Unverbindlich anfragen.',
    canonical_path:null,schema_type:'WebPage',focus_keyword:'Fahrzeugaufbereitung Horb',llms_summary:null}});
  TEXTE.forEach(([key,title,body],index)=>rows.push({table:'dk_contents',values:{id:KONFIGURATOR_PREFIX+key,kind:'baustein',title:'Konfigurator · '+title,body,media_ids:'[]',sort_order:500+index*10}}));
  FAQ.forEach(([id,question,answer],index)=>rows.push({table:'dk_faq',values:{id,question,answer,shown_on:JSON.stringify([KONFIGURATOR_PAGE_PATH]),sort_order:500+index*10}}));
  return rows;
}
