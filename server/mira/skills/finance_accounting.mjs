import {group,id,string,choice,orderContext} from './shared.mjs';
import {need,berlinISO} from '../../../src/domain.mjs';
import {orderBalance,activeInvoices} from '../../../src/order-billing.mjs';
import {ledgerSnapshot,radar} from '../../finance-workspace.mjs';
import {ACCOUNTING_DOCUMENT_VISIBLE} from '../../accounting.mjs';
import {permitsReceiptAutomation} from '../../mailbox-policy.mjs';
import {bankReview} from '../../bank-accounting.mjs';
import {invoiceInfo} from '../../qonto-billing.mjs';
const skill=group('finance_accounting');
export const finance=[
  skill('get_finance_kpi_snapshot','read',{month:{...string(7),pattern:'^20[0-9]{2}-(0[1-9]|1[0-2])$'},period:choice('month','quarter','year')},async(env,p,scope)=>{
    need(!scope,'Finanzkennzahlen gehören zum Betriebsbereich.',409);
    const [year,month]=p.month.split('-').map(Number),length={month:1,quarter:3,year:12}[p.period];
    const first=Math.floor((month-1)/length)*length;
    const date=index=>new Date(Date.UTC(year,index,1)).toISOString().slice(0,10);
    const from=date(first),to=date(first+length);
    const ledger=await ledgerSnapshot(env,berlinISO(from+'T00:00'),berlinISO(to+'T00:00'));
    const rows=(await env.DB.prepare("SELECT data FROM orders WHERE synthetic=0 AND json_extract(data,'$.invoice') IS NOT NULL AND json_extract(data,'$.trash.deletedAt') IS NULL AND COALESCE(json_extract(data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')").all()).results;
    let openCents=0,taxCents=0,unknownTaxes=0;
    for(const row of rows){
      const o=JSON.parse(row.data);
      openCents+=orderBalance(o).open??0;
      for(const inv of activeInvoices(o)){
        const day=(inv.issueDate??inv.at??inv.createdAt??'').slice(0,10);
        if(day>=from&&day<to){
          if(Number.isSafeInteger(inv.taxCents))taxCents+=inv.taxCents;
          else if(Number.isInteger(inv.vatBasisPoints))taxCents+=Math.round(inv.totalCents*inv.vatBasisPoints/(10000+inv.vatBasisPoints));
          else unknownTaxes++;
        }
      }
    }
    return {from,toExclusive:to,currency:'EUR',...ledger,openCents,estimatedInvoiceTaxCents:unknownTaxes?null:taxCents};
  }),
  skill('list_open_receipts_and_matches','read',{},async(env,_p,scope)=>{
    need(!scope,'Belege gehören zum Betriebsbereich.',409);
    const [{review,missing},matches,docs]=await Promise.all([radar(env),bankReview(env),env.DB.prepare(`SELECT d.id,d.filename name,d.received_at receivedAt
      FROM accounting_documents d WHERE d.synthetic=0 AND ${ACCOUNTING_DOCUMENT_VISIBLE} AND ${permitsReceiptAutomation}
      AND COALESCE((SELECT category FROM accounting_classifications WHERE document_id=d.id ORDER BY version DESC LIMIT 1),'UNCLEAR')='UNCLEAR'
      AND NOT EXISTS(SELECT 1 FROM accounting_bank_classifications c WHERE c.document_id=d.id) ORDER BY d.received_at LIMIT 24`).all()]);
    return {review,missing,documents:docs.results,matches:matches.slice(0,12)};
  }),
  skill('trigger_receipt_qonto_match','write',{},async(_env,_p,scope)=>{
    need(!scope,'Der Belegabgleich gehört zum Betriebsbereich.',409);
    return {tool:'receipt.hunt',input:{},summary:'Fehlende Belege suchen und eindeutige Treffer an Qonto übergeben.'};
  }),
  skill('prepare_invoice_draft','write',{orderId:id},async(env,p,scope)=>{
    const o=await orderContext(env,p.orderId,scope);
    need(o.offer&&!o.invoice,'Ein freier Rechnungsentwurf mit Angebot wird benötigt.',409);
    const base=o.invoiceDraft??o.offer;
    return {tool:'invoice.draft.fromOffer',input:{orderId:o.id,version:o.version},summary:'Rechnungsentwurf aus Angebot speichern',details:[o.wg,o.source.name,(base.totalCents/100).toFixed(2)+' EUR',...(base.lines??[]).map(l=>l.title)]};
  }),
  skill('prepare_payment_reminder','read',{orderId:id},async(env,p,scope)=>{
    const o=await orderContext(env,p.orderId,scope),info=await invoiceInfo(env,o);
    need(info?.overdue&&info.reminderDraft,'Für diese Rechnung ist keine Erinnerung fällig.',409);
    return {number:o.invoice.number,draft:info.reminderDraft};
  })
];
