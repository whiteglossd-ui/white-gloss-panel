import {readFile} from 'node:fs/promises';
import {COMPANY} from '../src/company.mjs';
import {berlin,need} from '../src/domain.mjs';
import {activeInvoices} from '../src/order-billing.mjs';
import {assertRecordOperation} from '../src/record-compat.mjs';
import {getOrder} from '../src/worker.mjs';
import {embedLogo,pdfLayout} from './pdf-layout.mjs';
import {pdfResponse} from './qonto-billing.mjs';

const euro=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
const libraryURL=new URL('../dist/pdf/library.mjs',import.meta.url);
let fontBytes;

function relatedInvoice(order,payment){
  if(payment.invoiceId){
    return [order.invoice,...(order.supplementaryInvoices??[]),...(order.invoiceHistory??[])]
      .find(invoice=>invoice?.id===payment.invoiceId);
  }
  const active=activeInvoices(order);
  if(active.length===1&&active[0]===order.invoice&&!order.invoiceHistory?.length)return active[0];
}

export async function downloadCashReceipt(env,orderId,paymentId){
  need(orderId&&paymentId,'Auftrag und Zahlung fehlen.');
  const order=await getOrder(env,orderId);
  assertRecordOperation(order,'customer-document');
  const payment=order.payments?.find(item=>item.id===paymentId);
  need(payment?.method==='Bar'&&payment.cashConfirmed===true&&!payment.cancelledAt,'Keine bestätigte Barzahlung gefunden.',404);
  need(Number.isSafeInteger(payment.amountCents)&&payment.amountCents>0&&Number.isFinite(Date.parse(payment.at)),
    'Betrag oder Datum der Barzahlung ist unvollständig.',409);

  const invoice=relatedInvoice(order,payment),company=order.return?.business??order.intake?.business??COMPANY;
  const {PDFDocument,rgb,fontkit,setCharacterSpacing}=await import(libraryURL.href);
  const doc=await PDFDocument.create();
  doc.registerFontkit(fontkit);
  fontBytes??=await readFile(new URL('../dist/pdf/NotoSans.ttf',import.meta.url));
  const font=await doc.embedFont(fontBytes,{subset:true});
  doc.setTitle('Barquittung · '+order.wg);
  doc.setAuthor(company.name);
  const pdf=pdfLayout({doc,font,rgb,ops:{setCharacterSpacing},documentName:'Barquittung',reference:order.wg,company,
    synthetic:order.synthetic,testNotice:'TEST · Kein echter Zahlungsbeleg',logo:await embedLogo(doc)});
  pdf.newPage();
  pdf.title('Quittung über Barzahlung',[company.name,company.street+' · '+company.city]);
  pdf.field('Erhalten von',order.source?.name);
  pdf.field('Auftrag',order.wg);
  if(invoice?.number)pdf.field('Rechnung',invoice.number);
  pdf.field('Zahlungsreferenz',payment.id);
  pdf.field('Zahlung erhalten am',berlin(payment.at));
  pdf.totalRow('Betrag bar erhalten',euro.format(payment.amountCents/100));
  await pdf.signatureBox('Unterschrift des Zahlungsempfängers',null);
  pdf.finish();
  const safe=value=>String(value).replace(/[^a-zA-Z0-9_-]/g,'_');
  return pdfResponse({bytes:await doc.save(),filename:safe(order.wg)+'-Barquittung-'+safe(payment.id)+'.pdf'});
}
