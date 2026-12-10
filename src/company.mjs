// Public business identity verified at https://white-gloss.de/impressum on 2026-10-03.
// WhatsApp number also verified in the published website ca4fbc77 and current main b40e024, src/data/site.ts.
export function industryTerms(profile='automotive'){
  if(profile==='trades')return {amendment:'Befund / Nachtrag nach Vorprüfung',object:'Projekt',objects:'Projekte',protocols:'Arbeitsprotokolle',pickup:'Transportservice'};
  if(profile==='services')return {amendment:'Befund / Nachtrag nach Vorprüfung',object:'Objekt',objects:'Objekte',protocols:'Protokolle',pickup:'Transportservice'};
  return {amendment:'Befund nach Wäsche / Sichtprüfung',object:'Fahrzeug',objects:'Fahrzeuge',protocols:'Fahrzeugprotokolle',pickup:'Hol- und Bringservice'};
}
export const COMPANY=Object.freeze({name:'White Gloss Detailing',terms:Object.freeze(industryTerms()),owner:'Lars Hägele',street:'Arnistal 27',city:'72160 Horb am Neckar',country:'Deutschland',phone:'0152 33540284',whatsapp:'4915233540284',email:'info@white-gloss.de',website:'https://white-gloss.de'});
