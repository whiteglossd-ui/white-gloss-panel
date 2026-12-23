// Texte und Fotos zu den Fragen, Stufen und Zielen des Konfigurators (Vertrag v4). Die Titel stehen fest auf der Webseite, weil die
// Rechnung an den Stufen hängt. Lars ändert im Panel den Erklärungssatz und das Foto.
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
  ['frage:material','Sitzbezug','Woraus sind deine Sitze? Danach richtet sich die Pflege.'],
  ['option:material:stoff','Sitzbezug: Stoff','Stoff reinigen wir mit dem Innenraum.'],
  ['option:material:leder','Sitzbezug: Leder','Leder reinigen wir mit dem Innenraum. Pflege und Farbauffrischung kannst du dazu wählen.'],
  ['option:material:alcantara','Sitzbezug: Alcantara','Alcantara reinigen wir faserschonend. Du findest das bei den Leistungen.'],
  ['option:sitze:leicht','Sitzflecken: Keine','Gebrauchsspuren, aber keine Flecken auf den Sitzen.'],
  ['option:sitze:mittel','Sitzflecken: Einzelne Flecken','Einzelne Flecken, zum Beispiel Kaffee auf dem Beifahrersitz. Bei Leder: leicht abgegriffen.'],
  ['option:sitze:stark','Sitzflecken: Starke Flecken','Mehrere tief eingezogene Flecken, bei Leder auch abgeriebene Farbe. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:tierhaare:keine','Tierhaare: Keine','Du siehst keine Tierhaare im Auto.'],
  ['option:tierhaare:leicht','Tierhaare: Wenig','Einzelne Haare auf Sitzen oder im Kofferraum.'],
  ['option:tierhaare:mittel','Tierhaare: Viel','Haare sitzen in Polstern und Teppichen.'],
  ['option:tierhaare:stark','Tierhaare: Extrem','Viele fest sitzende Haare im ganzen Auto. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:geruch:keine','Geruch: Keiner','Im Auto riecht es neutral oder der Geruch verfliegt beim Lüften.'],
  ['option:geruch:deutlich','Geruch: Leicht','Der Geruch kommt nach dem Lüften zurück.'],
  ['option:geruch:stark','Geruch: Stark','Starker Geruch, zum Beispiel nach Rauch. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['option:dachhimmel:keine','Dachhimmel: Sauber','Der Dachhimmel braucht keine eigene Reinigung.'],
  ['option:dachhimmel:leicht','Dachhimmel: Leicht','Leichte Verschmutzung. Das ist in der Innenreinigung inklusive.'],
  ['option:dachhimmel:flecken','Dachhimmel: Flecken','Einzelne Flecken am Dachhimmel.'],
  ['option:dachhimmel:stark','Dachhimmel: Stark','Die ganze Fläche ist verschmutzt. Wir sehen sie uns vor Ort an.'],
  ['frage:aussen','Außen','Schau auf die Türen und den Bereich hinter den Rädern.'],
  ['option:aussen:leicht','Außen: Leicht','Normaler Straßenschmutz.'],
  ['option:aussen:mittel','Außen: Mittel','Insekten, Baumharz oder hartnäckiger Schmutz.'],
  ['option:aussen:stark','Außen: Stark','Starke Ablagerungen wie Teer oder Flugrost. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['frage:felgen','Felgen','Wie fest sitzt der Bremsstaub?'],
  ['option:felgen:leicht','Felgen: Leicht','Leichter Staub auf den Felgen.'],
  ['option:felgen:mittel','Felgen: Mittel','Sichtbarer Bremsstaub an den Speichen.'],
  ['option:felgen:stark','Felgen: Stark','Eingebrannter Bremsstaub und feste Ablagerungen. Richtwert: Den Endpreis nennen wir nach der Prüfung.'],
  ['frage:lack','Lack','Achte in der Sonne auf Glanz, Kratzer und Schleier (Hologramme).'],
  ['option:lack:leicht','Lack: Gut erhalten','Der Lack glänzt, kaum Kratzer.'],
  ['option:lack:mittel','Lack: Waschspuren','Matter Lack, feine Kratzer oder Hologramme, also Schleier im Gegenlicht.'],
  ['option:lack:stark','Lack: Stark beansprucht','Deutliche Kratzer, verwitterter Lack. Richtwert: Wie viel Korrektur möglich ist, sehen wir vor Ort.'],
  ['option:lack:unsicher','Lack: Unsicher','Wir sehen uns den Lack mit dir an und klären den Aufwand vorab.'],
  ['option:versiegelung:unbekannt','Vorhandener Schutz: Weiß nicht','Kein Problem, das sehen wir bei der Prüfung.'],
  ['option:versiegelung:keine','Vorhandener Schutz: Keiner','Der Lack ist ungeschützt.'],
  ['option:versiegelung:wachs','Vorhandener Schutz: Wachs','Wachs oder Sprühversiegelung ist auf dem Lack.'],
  ['option:versiegelung:keramik','Vorhandener Schutz: Keramik','Eine Politur trägt die Versiegelung ab. Danach braucht der Lack neuen Schutz.'],
  ['frage:leasing','Leasingrückgabe','Gibst du das Auto bald an den Leasinggeber zurück?'],
  ['option:leasing:nein','Leasingrückgabe: Nein','Das Auto bleibt bei dir oder du verkaufst es.'],
  ['option:leasing:ja','Leasingrückgabe: Ja','Wir prüfen es vor der Rückgabe und schlagen dir die passenden Arbeiten vor.'],
  ['ziel:alltag','Sauber für den Alltag','Innen und außen gründlich sauber.'],
  ['ziel:wie_neu','Wie neu','Tiefenreinigung innen, Politur mit Versiegelung außen.'],
  ['ziel:lackglanz','Mehr Lackglanz','Lack gründlich reinigen, polieren und versiegeln.'],
  ['ziel:schutz','Lack schützen','Versiegelung für den Lack, auf Wunsch Keramik.'],
  ['ziel:leasing','Leasingrückgabe','Vorbereiten, damit möglichst wenig nachzuzahlen ist. Auch nach der Aufbereitung kann bei der Leasingrückgabe eine Nachzahlung anfallen.'],
  ['ziel:verkauf','Verkauf vorbereiten','Innen tief gereinigt, Lack ohne Ablagerungen.']
]).map(row=>Object.freeze(row)));

/** Startwerte für dk_contents. @returns {{table:string,values:Record<string,any>}[]} */
export function fragenSeedRows(){
  return FRAGEN.map(([key,title,body],index)=>({table:'dk_contents',values:{id:KONFIGURATOR_PREFIX+key,kind:'baustein',title,body,media_ids:'[]',sort_order:800+index*10}}));
}
