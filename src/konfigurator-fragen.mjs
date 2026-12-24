// Texte und Fotos zu den Fragen und Stufen des Konfigurators (Vertrag ab v4).
// Die Titel der Fragen und Stufen stehen fest auf der Webseite, weil die Rechnung daran hängt. Lars ändert im Panel den Erklärungssatz
// und das Foto. Ziele („ziel:…“) haben auch einen änderbaren Titel und gehen in v5 mit dem Angebot zur Webseite.
import {ANGEBOT_V10} from './konfigurator-angebot.mjs';
import {KONFIGURATOR_PREFIX} from './konfigurator-texte-vorlage.mjs';

/** Zeilen der Begutachtung in Anzeigereihenfolge. */
export const FRAGEN_ZEILEN=Object.freeze(['fahrzeug','luxus','innen','sitze','material','tierhaare','geruch','dachhimmel','aussen','felgen','lack','versiegelung','leasing']);
/** Schlüssel in live.texte und live.fotos, nur ab v4. */
export const FRAGEN_PATTERN=new RegExp('^(?:frage:(?:'+FRAGEN_ZEILEN.join('|')+')|option:(?:'+FRAGEN_ZEILEN.join('|')+'):[a-z0-9_-]{1,30}|ziel:[a-z0-9_-]{1,30})$');

/** Heutige Texte der Webseite: [Schlüssel, Titel, Text]. @type {readonly (readonly [string,string,string])[]} */
export const FRAGEN=Object.freeze(/** @type {[string,string,string][]} */([
  ['option:fahrzeug:kleinwagen','Kleinwagen','z. B. Fiat 500'],
  ['option:fahrzeug:kompakt','Kompaktklasse','z. B. VW Golf'],
  ['option:fahrzeug:mittelklasse','Mittelklasse','auch Kombis'],
  ['option:fahrzeug:limousine','Limousine','z. B. BMW 5er'],
  ['option:fahrzeug:suv','SUV / Geländewagen','z. B. VW Tiguan'],
  ['option:fahrzeug:cabrio','Cabrio','Stoff- oder Klappdach'],
  ['option:fahrzeug:van','Van / Transporter','z. B. VW Bus'],
  ['option:fahrzeug:oldtimer','Oldtimer','Preis nach Prüfung'],
  ['frage:luxus','Luxusfahrzeug','Zum Beispiel S-Klasse · Wir rufen dich zurück und nennen den Preis nach der Prüfung'],
  ['frage:innen','Innenraum','Liegen nur ein paar Krümel auf der Matte oder sitzt der Schmutz schon im Teppich?'],
  ['option:innen:leicht','Innenraum: Leicht','Alltagsspuren, etwas Staub und Krümel.'],
  ['option:innen:mittel','Innenraum: Mittel','Sichtbare Flecken, Sand in Teppichen, deutliche Gebrauchsspuren.'],
  ['option:innen:stark','Innenraum: Stark','Starke Verschmutzung, viele Flecken, lange nicht gereinigt. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:innen:katastrophal','Innenraum: Katastrophal','So stark verschmutzt, dass wir das Auto persönlich ansehen. Einen Neuwagen darfst du danach nicht erwarten.'],
  ['frage:material','Sitzbezug','Woraus sind deine Sitze? Danach richtet sich die Pflege.'],
  ['option:material:stoff','Sitzbezug: Stoff','Stoff reinigen wir mit dem Innenraum.'],
  ['option:material:leder','Sitzbezug: Leder','Leder reinigen wir mit dem Innenraum. Pflege und Farbauffrischung kannst du dazu wählen.'],
  ['option:material:alcantara','Sitzbezug: Alcantara','Alcantara reinigen wir faserschonend. Du findest das bei den Leistungen.'],
  ['option:material:gemischt','Sitzbezug: Gemischt','Zum Beispiel Leder mit Stoff oder Alcantara. Wir reinigen jedes Material passend.'],
  ['option:material:weiss_nicht','Sitzbezug: Weiß nicht','Kein Problem, das sehen wir bei der Annahme.'],
  ['option:sitze:leicht','Sitzflecken: Keine','Gebrauchsspuren, aber keine Flecken auf den Sitzen.'],
  ['option:sitze:mittel','Sitzflecken: Einzelne Flecken','Einzelne Flecken, zum Beispiel Kaffee auf dem Beifahrersitz. Bei Leder: leicht abgegriffen.'],
  ['option:sitze:stark','Sitzflecken: Starke Flecken','Mehrere tief eingezogene Flecken, bei Leder auch abgeriebene Farbe. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:tierhaare:keine','Tierhaare: Keine','Du siehst keine Tierhaare im Auto.'],
  ['option:tierhaare:leicht','Tierhaare: Wenig','Einzelne Haare auf Sitzen oder im Kofferraum.'],
  ['option:tierhaare:mittel','Tierhaare: Viel','Haare sitzen in Polstern und Teppichen.'],
  ['option:tierhaare:stark','Tierhaare: Extrem','Viele fest sitzende Haare im ganzen Auto. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:geruch:keine','Geruch: Keiner','Im Auto riecht es neutral oder der Geruch verfliegt beim Lüften.'],
  ['option:geruch:leicht','Geruch: Leicht','Ein leichter Geruch, der nach dem Lüften fast weg ist.'],
  ['option:geruch:deutlich','Geruch: Deutlich','Der Geruch kommt nach dem Lüften zurück.'],
  ['option:geruch:stark','Geruch: Stark','Starker Geruch, zum Beispiel nach Rauch. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:dachhimmel:keine','Dachhimmel: Sauber','Normales Abwischen gehört zur Innenreinigung.'],
  ['option:dachhimmel:leicht','Dachhimmel: Leicht','Leichte Verschmutzung, die mehr braucht als Abwischen.'],
  ['option:dachhimmel:flecken','Dachhimmel: Flecken','Einzelne Flecken am Dachhimmel.'],
  ['option:dachhimmel:stark','Dachhimmel: Stark','Die ganze Fläche ist verschmutzt. Wir sehen sie uns vor Ort an.'],
  ['frage:aussen','Außen','Schau auf die Türen und den Bereich hinter den Rädern.'],
  ['option:aussen:leicht','Außen: Leicht','Normaler Straßenschmutz.'],
  ['option:aussen:mittel','Außen: Mittel','Insekten, Baumharz oder hartnäckiger Schmutz.'],
  ['option:aussen:stark','Außen: Stark','Starke Ablagerungen wie Teer oder Flugrost. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:aussen:katastrophal','Außen: Katastrophal','So stark verschmutzt, dass wir das Auto persönlich ansehen und den Preis danach nennen.'],
  ['frage:felgen','Felgen','Wie fest sitzt der Bremsstaub?'],
  ['option:felgen:leicht','Felgen: Leicht','Leichter Staub auf den Felgen.'],
  ['option:felgen:mittel','Felgen: Mittel','Sichtbarer Bremsstaub an den Speichen.'],
  ['option:felgen:stark','Felgen: Stark','Eingebrannter Bremsstaub und feste Ablagerungen. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['frage:lack','Lack','Achte in der Sonne auf Glanz, Kratzer und Schleier (Hologramme).'],
  ['option:lack:leicht','Lack: Gut erhalten','Der Lack glänzt, kaum Kratzer.'],
  ['option:lack:mittel','Lack: Waschspuren','Matter Lack, feine Kratzer oder Hologramme, also Schleier im Gegenlicht.'],
  ['option:lack:stark','Lack: Stark beansprucht','Deutliche Kratzer, verwitterter Lack. Tiefe Kratzer lassen sich nicht wegpolieren. Richtwert: Wie viel Korrektur möglich ist, sehen wir vor Ort.'],
  ['option:lack:katastrophal','Lack: Katastrophal','Schäden im ganzen Lack. Bei zu dünner Lackschicht ist eine Politur nur begrenzt möglich, deshalb begutachten wir ihn persönlich.'],
  ['option:lack:unsicher','Lack: Unsicher','Wir sehen uns den Lack mit dir an und klären den Aufwand vorab.'],
  ['option:versiegelung:unbekannt','Vorhandener Schutz: Weiß nicht','Kein Problem, das sehen wir bei der Prüfung.'],
  ['option:versiegelung:keine','Vorhandener Schutz: Keiner','Der Lack ist ungeschützt.'],
  ['option:versiegelung:wachs','Vorhandener Schutz: Wachs','Wachs oder Sprühversiegelung ist auf dem Lack.'],
  ['option:versiegelung:keramik','Vorhandener Schutz: Keramik','Eine Politur trägt die Versiegelung ab. Danach braucht der Lack neuen Schutz.'],
  ['frage:leasing','Leasingrückgabe','Gibst du das Auto bald an den Leasinggeber zurück?'],
  ['option:leasing:nein','Leasingrückgabe: Nein','Das Auto bleibt bei dir oder du verkaufst es.'],
  ['option:leasing:ja','Leasingrückgabe: Ja','Wir prüfen es vor der Rückgabe und schlagen dir die passenden Arbeiten vor.'],
  ...ANGEBOT_V10.ziele.map(item=>/** @type {[string,string,string]} */(['ziel:'+item.id,item.titel,item.text]))
]).map(row=>Object.freeze(row)));

/**
 * Texte der Paketauswahl (Wortlaut Lars, 24.12.2026, 02:11 Uhr), zu Express, Hol- und Bringservice und zum Preisrechner, dazu die Erklärung
 * je Paket, Zusatz, Express-Leistung und Partner. [Kennung, Titel im Panel, Text]. Aktiv, weil die Webseite genau diese Texte eingebaut hat.
 * @type {readonly (readonly [string,string,string])[]}
 */
export const ABSCHNITTE=Object.freeze(/** @type {[string,string,string][]} */([
  ['konfigurator:abschnitt:paketwahl:titel','Paketauswahl: Überschrift','Deine Pakete werden anhand deines Zustandes berechnet'],
  ['konfigurator:abschnitt:paketwahl:text','Paketauswahl: Erklärung','Du hast deinen Zustand angegeben. Wir haben eingerechnet, was dein Auto braucht. Der Preis auf jeder Karte ist dein Preis für genau dieses Auto.'],
  ['konfigurator:abschnitt:aufpreis:titel','Aufpreise: Überschrift','Warum kostet dein Zustand je Paket anders?'],
  ['konfigurator:abschnitt:aufpreis:text','Aufpreise: Erklärung','Jedes Paket enthält schon einen Teil der Arbeit. Was dein Auto darüber hinaus braucht, kommt dazu. Deshalb ist der Aufpreis je Paket verschieden. Bei Ceramic High End ist dein Zustand im Preis enthalten.'],
  ['konfigurator:abschnitt:express:titel','Express: Überschrift','Express, wenn gerade etwas frei ist'],
  ['konfigurator:abschnitt:express:text','Express: Erklärung','Für Autos in normalem Zustand. Schreib uns kurz per WhatsApp. Ist gerade eine Lücke frei, machen wir eine Uhrzeit aus und du bringst das Auto zu uns.'],
  ['konfigurator:abschnitt:express:tipp','Express: Bedingungen','Nur spontan, einen festen Termin können wir nicht zusagen. Nicht dabei: Shampoonieren, Flecken, Tierhaare, Geruch, Politur, Versiegelung und Abholung.'],
  ['konfigurator:abschnitt:express:stark','Express: bei zu starkem Zustand','Express passt nur bei normalem Zustand. Für dein Auto empfehlen wir Classic oder Signature.'],
  ['konfigurator:abschnitt:express:whatsapp','Express: vorbereitete WhatsApp-Nachricht','Hallo White-Gloss, habt ihr gerade eine Lücke für Express frei?'],
  ['konfigurator:abschnitt:holbring:text','Hol- und Bringservice: Erklärung',ANGEBOT_V10.holBring.text],
  ['konfigurator:abschnitt:preisrechner:text','So funktioniert der Preisrechner','Du beschreibst Auto und Zustand, wir empfehlen ein Paket. Der Gesamtpreis besteht aus dem Paketpreis nach Fahrzeuggröße, den Zusätzen für den Zustand und deinen Sonderleistungen.'],
  ['konfigurator:abschnitt:preisrechner:tipp','Preisrechner: Grenzen','Der Preis gilt nur, wenn deine Angaben stimmen. Tiefe Kratzer lassen sich nicht wegpolieren, bei zu dünner Lackschicht ist eine Politur nur begrenzt möglich. Bei sehr schlechtem Zustand darfst du keinen Neuwagen erwarten.'],
  ...ANGEBOT_V10.pakete.map(item=>['preistext:paket:'+item.id,item.titel,item.text]),
  ...ANGEBOT_V10.extras.map(item=>['preistext:extra:'+item.id,item.titel,item.text]),
  ...ANGEBOT_V10.express.map(item=>['preistext:express:'+item.id,item.label,item.text]),
  ...ANGEBOT_V10.partner.map(item=>['preistext:partner:'+item.id,item.label,item.text])
]).map(row=>Object.freeze(row)));

/** Startwerte für dk_contents. @returns {{table:string,values:Record<string,any>}[]} */
export function fragenSeedRows(){
  return [...FRAGEN.map(([key,title,body])=>[KONFIGURATOR_PREFIX+key,title,body]),...ABSCHNITTE]
    .map(([id,title,body],index)=>({table:'dk_contents',values:{id,kind:'baustein',title,body,media_ids:'[]',sort_order:800+index*10}}));
}
