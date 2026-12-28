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
 WHEN ${has(subject,['anfrage','angebotsanfrage','kostenvoranschlag'])} OR ${has(body,['ich interessiere mich','bitte um einen termin','was kostet','bitte um ein angebot','bitte um einen kostenvoranschlag'])} THEN 'inquiries'
 WHEN ${has(subject,['termin','appointment','kalendereinladung','einladung zum'])} OR ${has(body,['termin verschieben','termin absagen','termin bestätigen','wann wäre ein termin'])} THEN 'appointments'
 WHEN ${has(subject,['bestellung','bestellbestätigung','lieferung','versandbestätigung','lieferschein','order confirmation','shipment'])} OR ${has(files,['lieferschein'])} THEN 'suppliers'
 ELSE 'other' END`;
export const MAIL_CATEGORY_SQL=`COALESCE((SELECT category FROM mail_category_overrides override WHERE override.message_id=m.id AND override.synthetic=m.synthetic),(SELECT ai.category FROM mail_ai_classifications ai WHERE ai.message_id=m.id AND ai.status='DONE'),${MAIL_CATEGORY_RULE_SQL})`;
export const MAIL_CATEGORY_ELIGIBLE="m.direction='INBOUND' AND COALESCE(s.work_folder,m.folder) NOT IN ('Trash','Spam') AND m.folder NOT IN ('Trash','Spam')";
export async function mailCategoryCounts(env,synthetic,accountId=null){
  const rows=(await env.DB.prepare(`SELECT ${MAIL_CATEGORY_SQL} category,COUNT(*) total,SUM(CASE WHEN s.read_at IS NULL THEN 1 ELSE 0 END) unread FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id WHERE m.synthetic=? AND (? IS NULL OR m.account_id=?) AND ${MAIL_CATEGORY_ELIGIBLE} GROUP BY category`).bind(synthetic,accountId,accountId).all()).results;
  return Object.fromEntries(MAIL_CATEGORIES.map(({id})=>{const row=rows.find(item=>item.category===id);return [id,{total:Number(row?.total??0),unread:Number(row?.unread??0)}];}));
}

// Only a fully accepted outbound reply to this account and its original reply address closes an inquiry.
export const MAIL_UNANSWERED_SQL=`NOT EXISTS(SELECT 1 FROM mail_thread_links link JOIN mail_messages reply ON reply.id=link.message_id
      JOIN mail_deliveries delivery ON delivery.message_id=reply.id AND delivery.status='SENT'
      LEFT JOIN mail_message_render render ON render.message_id=m.id AND render.error IS NULL AND render.html_body IS NOT NULL
      WHERE link.reference_hash=m.message_id_hash AND reply.direction='OUTBOUND' AND reply.synthetic=m.synthetic
      AND reply.account_id=m.account_id AND reply.received_at>=m.received_at
      AND delivery.rejected_count=0 AND delivery.accepted_count>0
      AND EXISTS(SELECT 1 FROM json_each(reply.to_json) recipient
        WHERE lower(json_extract(recipient.value,'$.address')) IN (
          SELECT lower(json_extract(value,'$.address')) FROM json_each(COALESCE(render.reply_to_json,m.reply_to_json))
          UNION ALL SELECT lower(m.from_address) WHERE json_array_length(COALESCE(render.reply_to_json,m.reply_to_json))=0
        ))
      AND delivery.accepted_count >= (SELECT COUNT(*) FROM (
        SELECT lower(json_extract(value,'$.address')) AS address FROM json_each(reply.to_json)
        UNION SELECT lower(json_extract(value,'$.address')) FROM json_each(reply.cc_json)
        UNION SELECT lower(json_extract(value,'$.address')) FROM json_each(reply.bcc_json)
      )))`;
export const MAIL_SMART_TABS=Object.freeze([
  {id:'action',label:'Aktion nötig'}, {id:'customers',label:'Kunden'},
  {id:'finance',label:'Rechnungen & Bank'}, {id:'other',label:'Sonstiges'}
]);
const overrideIntention="EXISTS(SELECT 1 FROM mail_category_overrides c WHERE c.message_id=m.id AND c.synthetic=m.synthetic AND c.category IN ('inquiries','appointments'))";
export const MAIL_MARKETING_SQL=`(EXISTS(SELECT 1 FROM mail_list_metadata list WHERE list.message_id=m.id)
  OR ${has(subject,['newsletter','sonderangebot','black friday','werbung:','produktvorstellung','wochenrückblick'])}
  OR ${has(body,['vom newsletter abmelden','unsubscribe from this list','newsletter abbestellen','mailingliste abmelden','abmelden | impressum'])})`;
export const MAIL_INFORMATIONAL_SQL=`(EXISTS(SELECT 1 FROM mail_auto_metadata a WHERE a.message_id=m.id) OR ${has(subject,['terminbestätigung','termin bestätigt','termin-erinnerung','terminerinnerung','appointment confirmation','appointment reminder','automatische antwort','eingangsbestätigung','ihre anfrage ist eingegangen','ihre anfrage erhalten','zustellbericht','kalender: akzeptiert','accepted:', 'declined:'])}
  OR lower(m.from_address) GLOB '*[._-]no-reply@*' OR lower(m.from_address) GLOB '*[._-]noreply@*' OR lower(m.from_address) LIKE 'mailer-daemon@%' OR lower(m.from_address) LIKE 'no-reply@%' OR lower(m.from_address) LIKE 'noreply@%' OR lower(m.from_address) LIKE 'donotreply@%')`;
const request=`(${has(subject,['anfrage','termin?','termin verschieben','termin absagen','termin bestätigen','termin neu abstimmen','termin vereinbaren','request an appointment','appointment request'])}
  OR ${has(body,['ich interessiere mich','bitte um einen termin','was kostet','bitte um ein angebot','bitte um einen kostenvoranschlag','können sie','kann ich','hätten sie','wann wäre ein termin','termin verschieben','termin absagen','could you','can i book','please confirm','bitte bestätigen'])})`;
const actionState=`NOT EXISTS(SELECT 1 FROM mail_action_done a WHERE a.message_id=m.id) AND COALESCE(s.work_folder,m.folder)='INBOX' AND ${MAIL_UNANSWERED_SQL}
  AND NOT ${MAIL_MARKETING_SQL} AND (${overrideIntention} OR (NOT ${MAIL_INFORMATIONAL_SQL} AND ${request}))`;
export const MAIL_SMART_SQL=`CASE
  WHEN ${MAIL_MARKETING_SQL} THEN 'other'
  WHEN ${MAIL_CATEGORY_SQL} IN ('inquiries','appointments') THEN
    CASE WHEN ${actionState} THEN 'action' ELSE 'customers' END
  WHEN ${MAIL_CATEGORY_SQL} IN ('invoices','receipts') THEN 'finance'
  ELSE 'other' END`;

export async function smartMailActionCount(env,synthetic){
  const row=await env.DB.prepare(`SELECT COUNT(*) n FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id
    WHERE m.synthetic=? AND ${MAIL_CATEGORY_ELIGIBLE} AND ${actionState}
    AND (${MAIL_CATEGORY_SQL}) IN ('inquiries','appointments')`).bind(synthetic).first();
  return Number(row?.n??0);
}

// Kundenmails über gespeicherte Adressen, dazu bestehende Kategorie- und Smart-Einordnung.
// Werbung und Newsletter bleiben immer außen vor. Keine neuen externen Aufrufe.
export const MAIL_CUSTOMER_SQL=`(
  EXISTS(SELECT 1 FROM customers c WHERE c.synthetic=m.synthetic AND json_valid(c.data) AND json_extract(c.data,'$.emailKey')=lower(m.from_address))
  OR EXISTS(SELECT 1 FROM orders o WHERE o.synthetic=m.synthetic AND json_valid(o.data) AND lower(json_extract(o.data,'$.source.email'))=lower(m.from_address) AND json_extract(o.data,'$.trash.deletedAt') IS NULL)
)`;
export const MAIL_IMPORTANT_SQL=`(${MAIL_CATEGORY_ELIGIBLE} AND NOT ${MAIL_MARKETING_SQL} AND (
  (${MAIL_CATEGORY_SQL}) IN ('invoices','receipts','inquiries','appointments')
  OR (${MAIL_SMART_SQL}) IN ('action','customers','finance')
  OR ${MAIL_CUSTOMER_SQL}
))`;

export async function smartMailCounts(env,synthetic,accountId=null){
  const {results}=await env.DB.prepare(`SELECT ${MAIL_SMART_SQL} bucket,COUNT(*) n
    FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id
    WHERE m.synthetic=? AND (? IS NULL OR m.account_id=?) AND ${MAIL_CATEGORY_ELIGIBLE}
    GROUP BY bucket`).bind(synthetic,accountId,accountId).all();
  return Object.fromEntries(MAIL_SMART_TABS.map(({id})=>[id,Number(results.find(row=>row.bucket===id)?.n??0)]));
}
