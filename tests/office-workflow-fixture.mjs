import {randomUUID} from 'node:crypto';

export async function seedBankReview(env){
  const at='2026-09-18T10:00:00Z';
  await env.DB.prepare(`INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at)
    VALUES('org','DE-fixture',?,?,'completed','debit',11900,'EUR','Werkstattbedarf','Material',?,?,'{}',?)`).bind(randomUUID(),randomUUID(),at,at,at).run();
  const receipts=[];
  for(const name of ['Pflegemittel A','Pflegemittel B']){
    const id=randomUUID();receipts.push(id);
    await env.DB.prepare('INSERT INTO accounting_documents VALUES(?,0,?,?,?,?,?,?)').bind(id,name+'.pdf','application/pdf',randomUUID(),35,at,'PANEL').run();
    await env.DB.prepare('INSERT INTO accounting_classifications VALUES(?,?,1,?,?,?,?,?,?,?,?)').bind(randomUUID(),id,'CLEANING_SUPPLIES','QONTO_TRANSFER',11900,'2026-09-18',name,'',at,'owner').run();
  }
  return receipts;
}
