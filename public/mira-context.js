export function miraPageContext(doc,orderId){
  const hash=(doc.defaultView?.location.hash??'').slice(1),[route='overview',target='']=hash.split('=');
  const selected=doc.querySelector('#customerform[data-id]')?.dataset.id;
  const mail=doc.querySelector('.cc-reader [data-mail-source]')?.dataset.mailSource;
  const wa=doc.querySelector('#whatsapp-root .wa-chat [data-wa-selected]')?.dataset.waMessage??Array.from(doc.querySelectorAll('#whatsapp-root .wa-chat [data-wa-direction="incoming"]')).at(-1)?.dataset.waMessage;
  const receipt=doc.querySelector('[data-mira-entity-type="receipt"]:not([hidden]):not(dialog:not([open]))')?.dataset.miraEntityId;
  const [entityType,entityId]=selected?['customer',selected]:mail?['email',mail]:wa?['whatsapp',wa]:orderId?['order',orderId]:receipt?['receipt',receipt]:['calendar','kalender'].includes(route)?['calendar','']:['page',target];
  return {route:route.slice(0,64)||'overview',entityType,entityId:entityId.slice(0,80)};
}
export function miraContextLabel({route,entityType}){
  if(entityType==='email'||/^(mail|postfach)/.test(route))return 'E-Mail';
  if(route.startsWith('finance')||entityType==='receipt')return 'Finanzen';
  if(route.startsWith('settings'))return 'Einstellungen';
  return ({order:'Auftrag',customer:'Kundenakte',calendar:'Kalender',whatsapp:'WhatsApp'})[entityType]||
    ({orders:'Aufträge',customers:'Kunden',documents:'Cloud',inbox:'Nachrichten',chat:'Kundenchat',website:'Website',services:'Dienstleistungen',system:'System'})[route]||'Übersicht';
}
export function miraChips({route,entityType}){
  if(entityType==='order')return ['Angebot & Termin vorschlagen','Kunden-Update entwerfen','Rechnung vorbereiten'];
  if(['email','whatsapp'].includes(entityType)||/mail|nachricht|whatsapp|inbox/i.test(route))return ['Daten in Auftrag übernehmen','Antwort im Firmenstil','Termin prüfen'];
  if(route.startsWith('finance')||entityType==='receipt')return ['Monatsüberblick erklären','Offene Belege klären','Überfällige mahnen'];
  if(entityType==='calendar'||/^(calendar|kalender)/.test(route))return ['Termin prüfen','Dringendste 3 Aufgaben','Tagesbriefing'];
  if(entityType==='customer')return ['Kundenverlauf zusammenfassen','Kunden-Update entwerfen','Termin prüfen'];
  return ['Tagesbriefing','Offene Angebote nachfassen','Dringendste 3 Aufgaben'];
}
