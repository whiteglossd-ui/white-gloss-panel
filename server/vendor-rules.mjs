const compact=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const aliases={openai:/\b(?:open\s?ai|chatgpt)\b/,meta:/\b(?:meta|facebk|facebook)\b/,hostinger:/\bhostinger\b/,google:/\bgoogle\b/,ionos:/\bionos\b/};
export function vendorAlias(value){const words=compact(value);return Object.keys(aliases).find(key=>aliases[key].test(words))??null;}
const iban=value=>typeof value==='string'&&/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value)?value:null;
const key=(type,value)=>value?type+':'+value:null;

/** Confirm rules per organization and require both the ledger identity and original's vendor. */
export function vendorKeys(bank,receipt){
  const provider=JSON.parse(bank.raw_json??'{}'),partner=compact(receipt.partner);
  if(partner.length<5)return [];
  const labels=[key('bank-iban',iban(provider.transfer?.counterparty_account_number)),
    key('bank-label',compact(bank.label)),key('card-name',compact(provider.card?.merchant_name))].filter(Boolean);
  const alias=vendorAlias(partner);
  if(alias&&alias===vendorAlias(bank.label))labels.push('vendor-alias:'+alias);
  return [...new Set(labels.flatMap(label=>[label+'|vendor:'+partner,...(alias?[label+'|vendor:'+alias]:[])]))];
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

// A learned rule is a shortcut only when the original supplies all matching
// evidence. It does not infer a date, amount, tax split or supplier by itself.
export async function learnedInvoiceFromText(env,text,recipient,sha256){
  const find=regex=>[...new Set([...text.matchAll(regex)].map(match=>match[1]))];
  const supplier=find(/^\s*(?:Aussteller|Rechnungssteller|Seller|Supplier)\s*[:–]\s*([^\n]{5,160})$/gim);
  const buyer=find(/^\s*(?:Rechnungsempfänger|Rechnung an|Bill to|Buyer)\s*[:–]\s*([^\n]{5,160})$/gim);
  const number=find(/^\s*(?:Rechnungsnummer|Invoice number|Rechnung Nr\.)\s*[:#]?\s*([A-Z0-9][A-Z0-9/-]{1,79})\s*$/gim);
  const date=find(/^\s*(?:Rechnungsdatum|Invoice date)\s*[:–]?\s*(\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})\s*$/gim);
  const amounts=labels=>find(new RegExp('^\\s*(?:'+labels+')\\s*[:–]?\\s*(?:EUR\\s*)?(\\d{1,8}[.,]\\d{2})(?:\\s*(?:EUR|€))?\\s*$','gim'));
  const [gross,net,tax]=[amounts('Brutto|Gesamtbetrag|Total due'),amounts('Netto|Net amount'),amounts('MwSt\\.|Umsatzsteuer|VAT amount')];
  if([supplier,buyer,number,date,gross,net,tax].some(values=>values.length!==1)||compact(buyer[0])!==compact(recipient)||!/(?:\bEUR\b|€)/i.test(text))return null;
  const [documentDate]=date.map(value=>value.replace(/^(\d{2})\.(\d{2})\.(\d{4})$/,'$3-$2-$1'));
  if(!Number.isFinite(Date.parse(documentDate))||new Date(documentDate).toISOString().slice(0,10)!==documentDate)return null;
  const [amountMinor,netMinor,taxMinor]=[gross,net,tax].map(values=>Number(values[0].replace(/[,.]/,'')));
  const vat=vendorVatBasisPoints({amountMinor,netMinor,taxMinor});
  if(vat===null||netMinor+taxMinor!==amountMinor||/\b(?:reverse charge|WG-000\d{3}|gutschrift|credit note)\b/i.test(text))return null;
  const vendor=vendorAlias(supplier[0])??compact(supplier[0]);
  const rule=await env.DB.prepare(`SELECT 1 FROM vendor_rules v JOIN settings o ON o.key='qontoOrganizationId'
    AND json_extract(o.value,'$')=v.organization_id WHERE substr(v.identity_key,-length(?))=? AND v.neutral=0
    AND v.category='OPERATING_EXPENSE' AND v.standard_type='invoice' AND v.vat_basis_points=?
    AND NOT EXISTS(SELECT 1 FROM accounting_documents d JOIN accounting_ai_reviews a ON a.document_id=d.id
      WHERE d.synthetic=0 AND d.sha256!=? AND json_extract(a.result_json,'$.invoiceNumber')=? AND json_extract(a.result_json,'$.amountMinor')=?)
    LIMIT 1`).bind('|vendor:'+vendor,'|vendor:'+vendor,vat,sha256,number[0],amountMinor).first();
  return rule?{kind:'invoice',amountMinor,netMinor,taxMinor,currency:'EUR',invoiceNumber:number[0],partner:supplier[0],recipient:buyer[0],
    incomingInvoice:true,documentDate,dueDate:null,payment:'unknown',confidence:.95,warnings:[],taxSplits:[{rate:vat/100,netMinor,taxMinor}],ready:true}:null;
}
