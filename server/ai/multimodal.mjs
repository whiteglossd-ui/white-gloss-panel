import {normalizeInvoiceIban} from '../supplier-drafts.mjs';
import {Worker} from 'node:worker_threads';

const {SaxesParser}=await import(new URL('../../dist/runtime/xml.mjs',import.meta.url).href);
const maxXml=512*1024;
const cents=value=>/^\d{1,8}(?:\.\d{1,2})?$/.test(value??'')?Number(value.split('.')[0])*100+Number((value.split('.')[1]??'').padEnd(2,'0')):null;
const toDay=value=>{
  const iso=value?.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso??''))return null;
  const time=Date.parse(iso);return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===iso?iso:null;
};

// Only exact, supported invoice fields are eligible for automatic use. A tree
// path (not a regex over XML text) keeps line VAT, buyer IDs and totals distinct.
export function parseStructuredInvoice(value){
  let xml;
  try{xml=typeof value==='string'?value:new TextDecoder('utf-8',{fatal:true}).decode(value);}catch{return null;}
  if(!xml||Buffer.byteLength(xml)>maxXml)return null;
  const path=[],frames=[],fields=new Map();let count=0;
  const parser=new SaxesParser({xmlns:true});
  parser.on('doctype',()=>{throw Error('DTD nicht erlaubt.');});
  parser.on('opentag',tag=>{
    if(++count>25000||path.length>=48)throw Error('XML zu umfangreich.');
    const root=path.length===0;
    if(root&&!((tag.local==='CrossIndustryInvoice'&&tag.uri==='urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100')||(tag.local==='Invoice'&&tag.uri==='urn:oasis:names:specification:ubl:schema:xsd:Invoice-2')))throw Error('Rechnungsformat nicht unterstützt.');
    const known=/^(?:urn:un:unece:uncefact:data:standard:(?:CrossIndustryInvoice|ReusableAggregateBusinessInformationEntity|UnqualifiedDataType):100|urn:oasis:names:specification:ubl:schema:xsd:(?:Invoice|CommonAggregateComponents|CommonBasicComponents)-2)$/;
    path.push(known.test(tag.uri)?tag.local:'?');frames.push('');
  });
  const append=text=>{if(frames.length){const i=frames.length-1;frames[i]+=text;}};
  parser.on('text',append);parser.on('cdata',append);
  parser.on('closetag',()=>{
    const key=path.join('/'),text=frames.pop().trim();path.pop();
    if(text)fields.set(key,fields.has(key)?null:text);
  });
  try{parser.write(xml).close();}catch{return null;}
  const cii=fields.has('CrossIndustryInvoice/ExchangedDocument/ID');
  const get=path=>fields.get((cii?'CrossIndustryInvoice/':'Invoice/')+path);
  const tx='SupplyChainTradeTransaction/',settlement=tx+'ApplicableHeaderTradeSettlement/',totals=settlement+'SpecifiedTradeSettlementHeaderMonetarySummation/';
  const id=get(cii?'ExchangedDocument/ID':'ID'),kind=get(cii?'ExchangedDocument/TypeCode':'InvoiceTypeCode');
  const partner=get(cii?tx+'ApplicableHeaderTradeAgreement/SellerTradeParty/Name':'AccountingSupplierParty/Party/PartyLegalEntity/RegistrationName');
  const recipient=get(cii?tx+'ApplicableHeaderTradeAgreement/BuyerTradeParty/Name':'AccountingCustomerParty/Party/PartyLegalEntity/RegistrationName');
  const documentDate=toDay(get(cii?'ExchangedDocument/IssueDateTime/DateTimeString':'IssueDate'));
  const currency=get(cii?settlement+'InvoiceCurrencyCode':'DocumentCurrencyCode');
  const amountMinor=cents(get(cii?totals+'GrandTotalAmount':'LegalMonetaryTotal/TaxInclusiveAmount'));
  const netMinor=cents(get(cii?totals+'TaxBasisTotalAmount':'LegalMonetaryTotal/TaxExclusiveAmount'));
  const taxMinor=cents(get(cii?totals+'TaxTotalAmount':'TaxTotal/TaxAmount'));
  const payable=get(cii?totals+'DuePayableAmount':'LegalMonetaryTotal/PayableAmount');
  if(kind!=='380'||!id||id.length>100||!partner||partner.length>180||!documentDate||currency!=='EUR'||!amountMinor||netMinor===null||taxMinor===null||amountMinor!==netMinor+taxMinor||payable&&cents(payable)!==amountMinor)return null;
  const iban=normalizeInvoiceIban(get(cii?settlement+'SpecifiedTradeSettlementPaymentMeans/PayeePartyCreditorFinancialAccount/IBANID':'PaymentMeans/PayeeFinancialAccount/ID'));
  const reference=get(cii?settlement+'PaymentReference':'PaymentMeans/PaymentID');
  return {...(iban?{iban}:{}),...(reference?{reference:reference.slice(0,140)}:{}),kind:'invoice',invoiceNumber:id,partner,documentDate,dueDate:toDay(get(cii?settlement+'SpecifiedTradePaymentTerms/DueDateDateTime/DateTimeString':'DueDate')),amountMinor,netMinor,taxMinor,currency,payment:'unknown',recipient:recipient?.slice(0,200)??null,lines:[],confidence:1,warnings:[],ready:true};
}

export function inspectReceiptPdf(bytes,timeout=5000){
  return new Promise(resolve=>{
    const copy=new Uint8Array(bytes);
    let worker;
    try{
      worker=new Worker(new URL('../cloud-text-worker.mjs',import.meta.url),{workerData:{bytes:copy,maxChars:26000,maxPages:12,invoice:true},transferList:[copy.buffer],resourceLimits:{maxOldGenerationSizeMb:128},stdout:true,stderr:true});
    }catch{resolve(null);return;}
    worker.stdout.resume();worker.stderr.resume();
    const done=value=>{clearTimeout(timer);resolve(value);void worker.terminate();};
    const timer=setTimeout(()=>done(null),timeout);
    worker.once('message',message=>done(!message?.error?message:null));
    worker.once('error',()=>done(null));worker.once('exit',()=>done(null));
  });
}

// Inspect an explicitly submitted preview without creating a document, running
// a provider call, or returning the full embedded text to the browser.
export async function inspectMiraAttachment(request){
  const source=request.headers.get('content-type')?.split(';')[0]?.trim();
  const max=source==='application/pdf'?8*1024*1024:maxXml;
  if(!['application/pdf','application/xml','text/xml'].includes(source))
    return {status:415,result:{error:'Für die lokale Prüfung bitte PDF oder Rechnungs-XML auswählen.'}};
  if(Number(request.headers.get('content-length'))>max)
    return {status:413,result:{error:'Datei ist für die Vorschau zu groß.'}};
  const reader=request.body?.getReader();
  if(!reader)return {status:400,result:{error:'Datei fehlt.'}};
  const blocks=[];let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>max){
        await reader.cancel();
        return {status:413,result:{error:'Datei ist für die Vorschau zu groß.'}};
      }
      blocks.push(value);
    }
  }finally{reader.releaseLock();}
  const bytes=Buffer.concat(blocks,size);
  if(!size||source==='application/pdf'&&bytes.subarray(0,5).toString()!=='%PDF-')
    return {status:415,result:{error:'Dateiinhalt ist kein gültiges PDF oder XML.'}};
  const snapshot=source==='application/pdf'?await inspectReceiptPdf(bytes):null;
  const invoice=source==='application/pdf'?
    (snapshot?.attachments??[]).map(item=>parseStructuredInvoice(item)).filter(Boolean):
    [parseStructuredInvoice(bytes)].filter(Boolean);
  if(invoice.length===1)return {status:200,result:{kind:'invoice',invoice:invoice[0]}};
  return {status:200,result:{kind:'manual',note:invoice.length>1?'Mehrere strukturierte Rechnungen gefunden. Bitte manuell prüfen.':
    snapshot?.text?.trim()?'PDF-Text gefunden, aber kein eindeutiges Rechnungs-XML.':'Kein eindeutiges Rechnungs-XML. Bitte manuell prüfen.'}};
}
