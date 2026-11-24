// Zusätzliche lokale Ansichten. Originalordner und Lesestatus werden nie verändert.
export const MAIL_CATEGORIES=Object.freeze([
  {id:'invoices',label:'Rechnungen'},
  {id:'receipts',label:'Belege / Zahlungen'},
  {id:'inquiries',label:'Kundenanfragen'},
  {id:'appointments',label:'Termine'},
  {id:'suppliers',label:'Lieferanten / Bestellungen'},
  {id:'other',label:'Sonstiges'}
]);
const fold=sql=>`replace(replace(replace(lower(${sql}),'Ä','ä'),'Ö','ö'),'Ü','ü')`;
const subject=fold("COALESCE(m.subject,'')"),body=fold("substr(COALESCE(m.text_body,''),1,20000)");
const files=fold("COALESCE((SELECT group_concat(filename,' ') FROM (SELECT filename FROM mail_attachments WHERE message_id=m.id LIMIT 20)),'')");
const has=(field,words)=>'('+words.map(word=>`instr(${field},'${word}')>0`).join(' OR ')+')';
// Eindeutige Betreff-/Dateihinweise haben Vorrang vor schwächeren Textsignalen.
export const MAIL_CATEGORY_RULE_SQL=`CASE
 WHEN ${has(subject,['rechnung','invoice','mahnung','gutschrift'])} OR ${has(files,['rechnung','invoice','gutschrift'])} OR ${has(body,['rechnungsnummer:','invoice number:'])} THEN 'invoices'
 WHEN ${has(subject,['quittung','kassenbon','zahlungsbestätigung','zahlungseingang','beleg','payment receipt'])} OR ${has(files,['quittung','kassenbon','receipt','beleg'])} THEN 'receipts'
 WHEN ${has(subject,['anfrage','angebotsanfrage','kostenvoranschlag','rundum-service'])} OR ${has(body,['ich interessiere mich','was kostet','bitte um ein angebot','bitte um einen kostenvoranschlag'])} THEN 'inquiries'
 WHEN ${has(subject,['termin','appointment','kalendereinladung','einladung zum'])} OR ${has(body,['termin verschieben','termin absagen','termin bestätigen','wann wäre ein termin'])} THEN 'appointments'
 WHEN ${has(subject,['bestellung','bestellbestätigung','lieferung','versandbestätigung','lieferschein','order confirmation','shipment'])} OR ${has(files,['lieferschein'])} THEN 'suppliers'
 ELSE 'other' END`;
export const MAIL_CATEGORY_SQL=`COALESCE((SELECT ai.category FROM mail_ai_classifications ai WHERE ai.message_id=m.id AND ai.status='DONE'),${MAIL_CATEGORY_RULE_SQL})`;
export const MAIL_CATEGORY_ELIGIBLE="m.direction='INBOUND' AND COALESCE(s.work_folder,m.folder) NOT IN ('Trash','Spam') AND m.folder NOT IN ('Trash','Spam')";
export async function mailCategoryCounts(env,synthetic,accountId=null){
  const rows=(await env.DB.prepare(`SELECT ${MAIL_CATEGORY_SQL} category,COUNT(*) total,SUM(CASE WHEN s.read_at IS NULL THEN 1 ELSE 0 END) unread FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id WHERE m.synthetic=? AND (? IS NULL OR m.account_id=?) AND ${MAIL_CATEGORY_ELIGIBLE} GROUP BY category`).bind(synthetic,accountId,accountId).all()).results;
  return Object.fromEntries(MAIL_CATEGORIES.map(({id})=>{const row=rows.find(item=>item.category===id);return [id,{total:Number(row?.total??0),unread:Number(row?.unread??0)}];}));
}
