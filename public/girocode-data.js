function validIban(iban){
  if(!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban))return false;
  let remainder=0;
  for(const char of iban.slice(4)+iban.slice(0,4)){
    remainder=/[A-Z]/.test(char)?(remainder*100+char.charCodeAt(0)-55)%97:(remainder*10+Number(char))%97;
  }
  return remainder===1;
}

export function giroCodePayload(invoice){
  if(!invoice||!['open','overdue'].includes(invoice.status)||(invoice.currency??invoice.payment?.currency??'EUR')!=='EUR')return null;
  const {beneficiary,iban,reference}=invoice.payment??{};
  const account=String(iban??'').replace(/ /g,'').toUpperCase(),amount=invoice.openCents;
  if(!validIban(account)||!Number.isSafeInteger(amount)||amount<1||amount>99999999999)return null;
  if(typeof beneficiary!=='string'||!beneficiary.trim()||[...beneficiary].length>70||typeof reference!=='string'||!reference.trim()||[...reference].length>140||/[\u0000-\u001f\u007f]/u.test(beneficiary+reference))return null;
  const epcAmount='EUR'+Math.floor(amount/100)+'.'+String(amount%100).padStart(2,'0');
  const payload=['BCD','002','1','SCT','',beneficiary.trim(),account,epcAmount,'','',reference.trim()].join('\n');
  return new TextEncoder().encode(payload).length<=331?payload:null;
}
