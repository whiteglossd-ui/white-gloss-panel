// Nur klar bezeichnete Finanznachweise gelangen automatisch in die Beleg-Inbox.
// Die Originalanhänge bleiben unabhängig von dieser Entscheidung im Mailarchiv.
const negative=/(auftragsbest[aä]tigung|bestellbest[aä]tigung|angebot|kostenvoranschlag|lieferschein|versand|agb|formular|signatur|logo|screenshot|profilbild)/i;
const financial=/(rechnung|invoice|quittung|kassenbon|zahlungsbeleg|payment.receipt|gutschrift|credit.note|mahnung)/i;
export function financialMailAttachment({subject='',filename='',inline=false}={}){
  if(inline||negative.test(filename)||negative.test(subject))return false;
  return financial.test(filename)||financial.test(subject);
}
