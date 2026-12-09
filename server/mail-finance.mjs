// Nur klar bezeichnete Finanznachweise gelangen automatisch in die Beleg-Inbox.
// Die Originalanhänge bleiben unabhängig von dieser Entscheidung im Mailarchiv.
const negative=/(auftragsbest[aä]tigung|bestellbest[aä]tigung|angebot|kostenvoranschlag|lieferschein|versand|agb|formular|signatur|logo|screenshot|profilbild)/i;
const financial=/(rechnung|invoice|quittung|kassenbon|zahlungsbeleg|payment.receipt|gutschrift|credit.note|mahnung)/i;
const ownInvoice=/(?:^|[^a-z0-9])WG-000\d{3}(?![a-z0-9])/i;
const decoration=/(?:^|[^a-z0-9])(?:logo\d*|avatar\d*|icon\d*|header\d*|banner\d*|image001)(?![a-z0-9])/i;
/** @param {{subject?: string, filename?: string, inline?: boolean, mime?: string, size?: number}} [attachment] */
export function receiptAttachmentPrefilter({subject='',filename='',inline=false,mime='',size}={}){
  if(inline||negative.test(filename)||negative.test(subject)||ownInvoice.test(filename)||ownInvoice.test(subject))return false;
  if(mime.startsWith('image/')&&(decoration.test(filename)||(Number.isSafeInteger(size)&&size<15*1024)))return false;
  return true;
}
/** @param {{subject?: string, filename?: string, inline?: boolean, mime?: string, size?: number}} [attachment] */
export function financialMailAttachment(attachment={}){
  return receiptAttachmentPrefilter(attachment)&&(financial.test(attachment.filename??'')||financial.test(attachment.subject??''));
}

// Authority documents use the same permissioned intake as invoices, but are
// classified before financial matching and never become a payment suggestion.
export function receiptTriageMailAttachment(attachment={}){
  return financialMailAttachment(attachment)||receiptAttachmentPrefilter(attachment)&&/\b(?:bescheid|agentur für arbeit|finanzamt)\b/i.test([attachment.filename,attachment.subject].join(' '));
}
