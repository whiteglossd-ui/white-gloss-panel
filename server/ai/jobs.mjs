import {transcribePendingWhatsApp} from './audio-intake.mjs';
import {mailboxBackground} from '../mailbox.mjs';
import {huntBankReceipts} from '../bank-accounting.mjs';
import {reviewPendingReceipts} from '../receipt-ai.mjs';
import {prepareSupplierDrafts} from '../supplier-drafts.mjs';
import {organizePendingDocuments} from '../document-organization.mjs';
import {processWhatsAppDocumentImports} from '../whatsapp.mjs';

const jobs=Object.freeze({
  mailbox:mailboxBackground,
  receipts:huntBankReceipts,
  review:reviewPendingReceipts,
  supplierDrafts:prepareSupplierDrafts,
  documents:organizePendingDocuments,
  whatsapp:processWhatsAppDocumentImports,
  whatsappAudio:transcribePendingWhatsApp
});

export async function runMiraJob(env,job){
  if(!Object.hasOwn(jobs,job))throw Error('Unbekannter Mira-Hintergrundjob.');
  // Called only by server maintenance with its existing lock, not by model/tool arguments.
  return jobs[job](env);
}
