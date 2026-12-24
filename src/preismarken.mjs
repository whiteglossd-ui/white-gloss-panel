// Preis-Platzhalter in Google-Titel und -Beschreibung. Öffentlich, im Editor und in der Freigabe heißen sie {preis:classic}.
// Gespeichert werden sie kurz ({p:c}): genau so lang wie der Preis, den die Webseite dort einsetzt („169 €“). So messen
// Datenbank und Prüfung die Länge, die Google später zeigt, und ein Titel scheitert nicht an der Länge des Platzhalters.
const MARKEN=Object.freeze({'{preis:classic}':'{p:c}','{preis:signature}':'{p:s}','{preis:ceramic}':'{p:k}','{preis:high_end}':'{p:h}'});
// Das Leasing-Paket gibt es seit 24.12.2026 nicht mehr: Leasingrückgabe = Signature (Lars, 02:12 Uhr). Alte Platzhalter werden zu Signature.
/** @template T @param {T} value @returns {T} */
export const ohneLeasingMarke=value=>typeof value==='string'?/** @type {any} */(value.replaceAll('{preis:leasing}','{preis:signature}').replaceAll('{p:l}','{p:s}')):value;
/** @type {Map<string,string>} */ const LANG=new Map(Object.entries(MARKEN).map(([lang,kurz])=>[kurz,lang]));

/** @template T @param {T} value @returns {T} */
export const markenKurz=value=>typeof value==='string'?/** @type {any} */(ohneLeasingMarke(value).replace(/\{preis:(?:classic|signature|ceramic|high_end)\}/g,lang=>MARKEN[/** @type {keyof typeof MARKEN} */(lang)])):value;
/** @template T @param {T} value @returns {T} */
export const markenLang=value=>typeof value==='string'?/** @type {any} */(ohneLeasingMarke(value).replace(/\{p:[cskh]\}/g,kurz=>LANG.get(kurz)??kurz)):value;

/** Spalten, in denen kurz gespeichert wird. */
export const MARKEN_SPALTEN=Object.freeze(['seo_title','seo_description']);
/** Datenbankzeile für Anzeige und KI: Platzhalter wieder in der bekannten Schreibweise. @param {any} row */
export const zeileLesbar=row=>row&&MARKEN_SPALTEN.some(column=>typeof row[column]==='string')
  ?{...row,...Object.fromEntries(MARKEN_SPALTEN.map(column=>[column,markenLang(row[column])]))}:row;
/** Protokollzeile: dasselbe in den gespeicherten Ständen (JSON-Text). @param {any} entry */
export const protokollLesbar=entry=>({...entry,before_json:markenLang(entry.before_json),after_json:markenLang(entry.after_json)});
