const compact=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const iban=value=>typeof value==='string'&&/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value)?value:null;
const key=(type,value)=>value?type+':'+value:null;

/** Confirm rules per organization and require both the ledger identity and original's vendor. */
export function vendorKeys(bank,receipt){
  const provider=JSON.parse(bank.raw_json??'{}'),partner=compact(receipt.partner);
  if(partner.length<5)return [];
  const labels=[key('bank-iban',iban(provider.transfer?.counterparty_account_number)),
    key('bank-label',compact(bank.label)),key('card-name',compact(provider.card?.merchant_name))].filter(Boolean);
  return [...new Set(labels)].map(label=>label+'|vendor:'+partner);
}
export function vendorVatBasisPoints(receipt){
  const net=receipt.netMinor,tax=receipt.taxMinor,gross=receipt.amountMinor;
  if(!Number.isSafeInteger(net)||net<=0||!Number.isSafeInteger(tax)||tax<0||gross!==net+tax)return null;
  const best=[0,700,1900].filter(rate=>Math.round(net*rate/10000)===tax);
  return best.length===1?best[0]:null;
}
export async function vendorRulesSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS vendor_rules(
    organization_id TEXT NOT NULL, identity_key TEXT NOT NULL, category TEXT NOT NULL,
    vat_basis_points INTEGER, standard_type TEXT NOT NULL, neutral INTEGER NOT NULL DEFAULT 0,
    confirmed_revision INTEGER NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(organization_id,identity_key))`).run();
}
export async function learnVendorRule(env,bank,doc,{category,neutral=false,bankClassificationId}){
  const review=JSON.parse(doc.result_json??'{}');
  const keys=vendorKeys(bank,{partner:doc.partner||review.partner});
  if(!keys.length)return;
  await env.DB.batch(keys.map(identity=>env.DB.prepare(`INSERT INTO vendor_rules
    SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM accounting_bank_classifications WHERE id=? AND actor='owner')
    ON CONFLICT(organization_id,identity_key) DO UPDATE SET category=excluded.category,
    vat_basis_points=excluded.vat_basis_points,standard_type=excluded.standard_type,neutral=excluded.neutral,
    confirmed_revision=excluded.confirmed_revision,updated_at=excluded.updated_at`)
    .bind(bank.organization_id,identity,category,vendorVatBasisPoints(review),review.kind??'unknown',Number(neutral),
      bank.revision_id,new Date().toISOString(),bankClassificationId)));
}
export async function confirmedVendorRule(env,bank,doc){
  if(doc.payment_path==='AI_REVIEW'&&(!Number.isFinite(doc.confidence)||doc.confidence<.80))return null;
  const keys=vendorKeys(bank,doc);
  if(!keys.length)return null;
  const rows=(await env.DB.prepare(`SELECT category,vat_basis_points,standard_type,neutral FROM vendor_rules
    WHERE organization_id=? AND identity_key IN (SELECT value FROM json_each(?))
    AND confirmed_revision!=?`).bind(bank.organization_id,JSON.stringify(keys),bank.revision_id).all()).results;
  if(!rows.length||rows.some(row=>JSON.stringify(row)!==JSON.stringify(rows[0])))return null;
  const rule=rows[0];
  return !rule.neutral&&rule.category==='OPERATING_EXPENSE'&&(rule.standard_type==='unknown'||rule.standard_type===doc.standard_type)
    &&(rule.vat_basis_points===null||rule.vat_basis_points===vendorVatBasisPoints({netMinor:doc.net_minor,taxMinor:doc.tax_minor,amountMinor:doc.amount_minor}))?rule:null;
}
