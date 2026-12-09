import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';

const cii=amount=>`<?xml version="1.0"?><rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocument><ram:ID>SUP-174</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20261119</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction><ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Lieferant GmbH</ram:Name></ram:SellerTradeParty></ram:ApplicableHeaderTradeAgreement><ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">19.00</ram:TaxTotalAmount><ram:GrandTotalAmount>${amount}</ram:GrandTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;

test('structured invoice intake reads exact cents and rejects inconsistent totals or DTDs',async()=>{
  const {parseStructuredInvoice}=await import('../server/ai/multimodal.mjs');
  const result=parseStructuredInvoice(cii('119.00'));
  assert.equal(result.invoiceNumber,'SUP-174');assert.equal(result.partner,'Lieferant GmbH');
  assert.equal(result.amountMinor,11900);assert.equal(result.netMinor,10000);assert.equal(result.taxMinor,1900);
  assert.equal(result.documentDate,'2026-11-19');assert.equal(result.payment,'unknown');
  assert.equal(parseStructuredInvoice(cii('120.00')),null);
  assert.equal(parseStructuredInvoice(cii('119.00').replace('?><','?><!DOCTYPE Invoice><')),null);
});

test('the isolated PDF reader extracts embedded Factur-X without sending the original externally',async()=>{
  const {parseStructuredInvoice,inspectReceiptPdf}=await import('../server/ai/multimodal.mjs');
  const pdf=await PDFDocument.create();pdf.addPage();await pdf.attach(new TextEncoder().encode(cii('119.00')),'factur-x.xml',{mimeType:'application/xml'});
  const result=await inspectReceiptPdf(await pdf.save());
  assert.equal(result.attachments.length,1);
  assert.equal(parseStructuredInvoice(result.attachments[0]).amountMinor,11900);
});

test('Mira attachment preview reads XML before PDF text without a provider',async()=>{
  const {inspectMiraAttachment}=await import('../server/ai/multimodal.mjs');
  const req=(type,body)=>new Request('https://panel.example.invalid/api/ki-assistent/attachment-preview',{method:'POST',headers:{'Content-Type':type},body});
  const xml=await inspectMiraAttachment(req('text/xml',cii('119.00')));
  assert.equal(xml.result.invoice.amountMinor,11900);
  const pdf=await PDFDocument.create();pdf.addPage();await pdf.attach(new TextEncoder().encode(cii('119.00')),'factur-x.xml',{mimeType:'application/xml'});
  assert.equal((await inspectMiraAttachment(req('application/pdf',await pdf.save()))).result.invoice.amountMinor,11900);
  assert.equal((await inspectMiraAttachment(req('application/pdf','not a PDF'))).status,415);
  assert.equal((await inspectMiraAttachment(req('application/xml','x'.repeat(513*1024)))).status,413);
});

test('authority deadline extraction rejects ambiguous, invalid, relative and non-authority dates',async()=>{
  const {authorityDeadline}=await import('../server/ai/authority-intake.mjs');
  assert.equal(authorityDeadline('Finanzamt Böblingen\nBitte antworten bis spätestens 7.1.2027.'),'2027-01-07');
  assert.equal(authorityDeadline('Finanzamt Böblingen\nBitte antworten bis spätestens 7.1.2027. Frist: 7.1.2027.'),'2027-01-07');
  for(const body of ['Finanzamt\nBis spätestens 31.2.2027','Finanzamt\nBis spätestens 7.1.2027, zahlbar bis 8.1.2027',
    'Rechnung\nBis spätestens 7.1.2027','Finanzamt\nInnerhalb von zwei Wochen'])assert.equal(authorityDeadline(body),null);
});

test('live verification requires the expected commit and refuses an unprotected Mira endpoint',async()=>{
  const {verifyLive}=await import('../scripts/verify-live.mjs'),commit='0'.repeat(40);
  const responses=async({pathname})=>pathname==='/healthz'?new Response('ok',{headers:{'x-panel-commit':commit}}):
    pathname==='/auth/login'?new Response('White Gloss',{headers:{'content-type':'text/html'}}):
    Response.json({error:'not authenticated'},{status:401});
  assert.equal((await verifyLive(commit,{fetchImpl:responses})).mira,3);
  await assert.rejects(verifyLive('1'.repeat(40),{fetchImpl:responses}),/Commitheader/);
  await assert.rejects(verifyLive(commit,{fetchImpl:url=>url.pathname==='/api/ki-assistent'?Response.json({ok:true}):responses(url)}),/ungeschützt/);
});
