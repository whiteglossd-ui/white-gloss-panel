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
  ['option:fahrzeug:kompakt','Kompakt','Kleinwagen und Kompaktwagen, z. B. VW Golf'],
  ['option:fahrzeug:mittelklasse','SUV-Limousine','Mittelklasse, Kombi, Cabrio, SUV, z. B. VW Tiguan'],
  ['option:fahrzeug:limousine','Limousine','z. B. BMW 5er'],
  ['option:fahrzeug:suv','SUV-Limousine','Mittelklasse, Kombi, Cabrio, SUV, z. B. VW Tiguan'],
  ['option:fahrzeug:cabrio','Cabrio','Stoff- oder Klappdach'],
  ['option:fahrzeug:van','Van-Transporter','z. B. VW Touran, Caddy, VW Bus'],
  ['option:fahrzeug:oldtimer','Oldtimer','Preis nach Prüfung'],
  ['frage:luxus','Luxusfahrzeug','Zum Beispiel S-Klasse. Diese Autos sehen wir uns immer persönlich an.'],
  ['frage:innen','Innenraum','Liegen nur ein paar Krümel auf der Matte oder sitzt der Schmutz schon im Teppich?'],
  ['option:innen:leicht','Innenraum: Leicht','Alltagsspuren, etwas Staub und Krümel.'],
  ['option:innen:mittel','Innenraum: Mittel','Sichtbare Flecken, Sand in Teppichen, deutliche Gebrauchsspuren.'],
  ['option:innen:stark','Innenraum: Stark','Starke Verschmutzung, viele Flecken, lange nicht gereinigt. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:innen:katastrophal','Innenraum: Katastrophal','Wir sehen uns dein Auto persönlich an und besprechen vorher, welche Spuren bleiben.'],
  ['frage:material','Sitzbezug','Woraus sind deine Sitze? Danach richtet sich die Pflege.'],
  ['option:material:stoff','Sitzbezug: Stoff','Stoff reinigen wir mit dem Innenraum.'],
  ['option:material:leder','Sitzbezug: Leder','Leder reinigen wir mit dem Innenraum. Pflege kannst du dazu wählen.'],
  ['option:material:alcantara','Sitzbezug: Alcantara','Alcantara reinigen wir faserschonend.'],
  ['option:material:gemischt','Sitzbezug: Gemischt','Zum Beispiel Stoff in der Mitte und Leder an den Seiten.'],
  ['option:material:weiss_nicht','Sitzbezug: Weiß nicht','Kein Problem. Wir sehen am Auto nach, was es ist.'],
  ['frage:sitze','Sitze','Wie sehen deine Sitze aus?'],
  ['option:sitze:leicht','Sitzflecken: Ohne Flecken','Gebrauchsspuren, aber keine Flecken auf den Sitzen.'],
  ['option:sitze:mittel','Sitzflecken: Einzelne Flecken','Einzelne Flecken, zum Beispiel Kaffee auf dem Beifahrersitz.'],
  ['option:sitze:stark','Sitzflecken: Starke Flecken','Mehrere tief eingezogene Flecken. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:tierhaare:keine','Tierhaare: Keine','Du siehst keine Tierhaare im Auto.'],
  ['option:tierhaare:leicht','Tierhaare: Leicht','Einzelne Haare auf Sitzen oder im Kofferraum.'],
  ['option:tierhaare:mittel','Tierhaare: Mittel','Haare sitzen in Polstern und Teppichen.'],
  ['option:tierhaare:stark','Tierhaare: Stark','Viele fest sitzende Haare im ganzen Auto. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:geruch:keine','Geruch: Keiner','Im Auto riecht es neutral.'],
  ['option:geruch:leicht','Geruch: Leicht','Du riechst es kurz beim Einsteigen, nach dem Lüften ist es weg.'],
  ['option:geruch:deutlich','Geruch: Mittel','Der Geruch kommt nach dem Lüften zurück.'],
  ['option:geruch:stark','Geruch: Stark','Starker Geruch, zum Beispiel nach Rauch. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:dachhimmel:keine','Dachhimmel: Sauber','Normales Abwischen ist in der Innenreinigung dabei.'],
  ['option:dachhimmel:leicht','Dachhimmel: Leicht','Leichter Grauschleier, noch keine Flecken.'],
  ['option:dachhimmel:flecken','Dachhimmel: Mittel','Einzelne Flecken am Dachhimmel.'],
  ['option:dachhimmel:stark','Dachhimmel: Stark','Die ganze Fläche ist verschmutzt. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['frage:aussen','Außen','Schau auf die Türen und den Bereich hinter den Rädern.'],
  ['option:aussen:leicht','Außen: Leicht','Normaler Straßenschmutz.'],
  ['option:aussen:mittel','Außen: Mittel','Insekten, Baumharz oder festsitzender Schmutz, der nach der Wäsche bleibt.'],
  ['option:aussen:stark','Außen: Stark','Viele schwarze Teerpunkte oder Flugrost, das sind kleine orange Punkte im Lack. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:aussen:katastrophal','Außen: Katastrophal','Wir sehen uns dein Auto persönlich an und besprechen vorher, welche Spuren bleiben.'],
  ['frage:felgen','Felgen','Wie fest sitzt der Bremsstaub?'],
  ['option:felgen:leicht','Felgen: Leicht','Leichter Staub auf den Felgen.'],
  ['option:felgen:mittel','Felgen: Mittel','Sichtbarer Bremsstaub an den Speichen.'],
  ['option:felgen:stark','Felgen: Stark','Eingebrannter Bremsstaub und feste Ablagerungen. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['frage:lack','Lack','Achte in der Sonne auf Glanz, Kratzer und Schleier (Hologramme).'],
  ['option:lack:leicht','Lack: Gut erhalten','Der Lack glänzt, kaum Kratzer.'],
  ['option:lack:mittel','Lack: Waschspuren','Matter Lack, feine Kratzer oder Hologramme, also Schleier im Gegenlicht.'],
  ['option:lack:stark','Lack: Stark beansprucht','Deutliche Kratzer, verwitterter Lack. Richtwert: Wie viel Korrektur möglich ist, sehen wir vor Ort.'],
  ['option:lack:katastrophal','Lack: Katastrophal','Wir sehen uns dein Auto persönlich an und besprechen vorher, welche Spuren bleiben.'],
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
  ['konfigurator:abschnitt:paketwahl:text','Paketauswahl: Erklärung','Du hast deinen Zustand angegeben. Wir haben eingerechnet, was dein Auto braucht.'],
  ['konfigurator:abschnitt:paketwahl:preis','Paketauswahl: Satz zum Preis','Der Preis auf jeder Karte ist dein Preis für genau dieses Auto.'],
  ['konfigurator:abschnitt:aufpreis:titel','Aufpreise: Überschrift','Warum kostet dein Zustand je Paket anders?'],
  ['konfigurator:abschnitt:aufpreis:text','Aufpreise: Erklärung','Jedes Paket enthält schon einen Teil der Arbeit. Was dein Auto darüber hinaus braucht, kommt dazu. Deshalb ist der Aufpreis je Paket verschieden. Bei Ceramic High End ist dein Zustand im Preis enthalten.'],
  ['konfigurator:abschnitt:express:titel','Express: Überschrift','Express, wenn spontan eine Lücke frei ist'],
  ['konfigurator:abschnitt:express:text','Express: Erklärung','Nur für Autos in normalem Zustand. Du bringst dein Auto selbst und fragst kurz per WhatsApp nach einer Uhrzeit. Einen festen Termin gibt es dafür nicht.'],
  ['konfigurator:abschnitt:express:tipp','Express: Bedingungen','Nicht dabei: Shampoonieren, Flecken, Tierhaare, Geruch, Politur und Versiegelung. Dafür sind Classic und Signature da.'],
  ['konfigurator:abschnitt:express:stark','Express: bei zu starkem Zustand','Express gibt es nur für Autos in normalem Zustand. Für dein Auto passen Classic oder Signature besser.'],
  ['konfigurator:abschnitt:express:whatsapp','Express: vorbereitete WhatsApp-Nachricht','Hallo White-Gloss, habt ihr spontan eine Lücke frei?'],
  ['konfigurator:abschnitt:holbring:text','Hol- und Bringservice: Erklärung',ANGEBOT_V10.holBring.text],
  // Jede Zeile ist auf der Webseite ein eigener Absatz.
  ['konfigurator:abschnitt:preisrechner:text','So funktioniert der Preisrechner',['Dein Auto. An Marke und Modell erkennen wir die Größe. Daraus ergibt sich der Grundpreis.',
    'Der Zustand. Beantworte die Fragen ehrlich, dann passt auch der Preis.',
    'Dein Paket. Wir empfehlen dir eins und fügen hinzu, was dein Auto braucht. Weitere Sonderleistungen kannst du selbst wählen.',
    'Oldtimer, Luxusautos und Luxus-Sportwagen sehen wir uns immer persönlich an. Dafür gibt es hier keinen Festpreis.',
    'Der Preis gilt, wenn deine Angaben stimmen. Weicht etwas ab, besprechen wir es vorher. Ohne deine Freigabe machen wir nichts.'].join('\n')],
  ['konfigurator:abschnitt:preisrechner:tipp','Preisrechner: Grenzen','Was nicht geht: Tiefe Kratzer, Steinschläge und Lackschäden lassen sich nicht wegpolieren. Wir messen die Lackdicke. Ist der Lack zu dünn, polieren wir nur schonend. Bei einem sehr schlechten Zustand holen wir das Beste heraus, aber es wird kein Neuwagen. Welche Spuren bleiben, besprechen wir vorher.'],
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
