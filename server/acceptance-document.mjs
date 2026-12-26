import {readFile} from 'node:fs/promises';
import {digest} from './auth.mjs';
import {need,berlin} from '../src/domain.mjs';
import {COMPANY} from '../src/company.mjs';
import {priceNote} from '../src/catalog.mjs';
import {linePriceLabel} from '../src/assessment.mjs';
import {protocolAsset} from './protocol-document.mjs';
import {pdfLayout,embedLogo} from './pdf-layout.mjs';
// Order confirmation on a durable medium: contract content, consents, signature and the withdrawal information shown.
let rendering=false,fontBytes;
const libraryURL=new URL('../dist/pdf/library.mjs',import.meta.url);
export const acceptanceFilename=order=>order.wg.replace(/[^A-Za-z0-9_-]/g,'_')+'-Auftragsbestaetigung.pdf';
const euro=cents=>new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format((cents??0)/100);
async function signatureBytes(env,order,signature){
  if(!signature)return null;
  if(String(signature).startsWith('data:image/png;base64,'))return {mime:'image/png',bytes:Buffer.from(String(signature).slice(22),'base64')};
  const asset=await protocolAsset(env,order,signature,'acceptance');return {mime:asset.mime,bytes:asset.bytes};
}
export async function acceptanceDocument(env,order){
  const a=order.acceptance,offer=a?.snapshot?.offer??order.offer,source=a?.snapshot?.source??order.source;need(a&&offer,'Für diesen Auftrag liegt noch keine Annahme vor.',409);
  need(!rendering,'Ein anderes PDF wird gerade erstellt. Bitte kurz erneut versuchen.',429);rendering=true;
  try{
    const {PDFDocument,rgb,fontkit,setCharacterSpacing}=await import(libraryURL.href),doc=await PDFDocument.create();doc.registerFontkit(fontkit);
    fontBytes??=await readFile(new URL('../dist/pdf/NotoSans.ttf',import.meta.url));const font=await doc.embedFont(fontBytes,{subset:true});
    const company=a.snapshot?.business??COMPANY;
    doc.setTitle('Auftragsbestätigung · '+order.wg);doc.setAuthor(company.name+' · '+company.owner);doc.setSubject('Auftragsbestätigung mit Widerrufsbelehrung');doc.setCreationDate(new Date(a.at));doc.setModificationDate(new Date(a.at));
    const pdf=pdfLayout({doc,font,rgb,ops:{setCharacterSpacing},documentName:'Auftragsbestätigung',reference:order.wg,company:company,synthetic:order.synthetic,testNotice:'TEST · Keine echte Auftragsbestätigung',wordmark:company.name===COMPANY.name?null:company.name,slogan:false,logo:company.name===COMPANY.name?await embedLogo(doc):null});
    const {paragraph,heading,field}=pdf,{muted:grey,red}=pdf.colors;
    pdf.newPage();pdf.title('Auftragsbestätigung'+(offer.replaces||a.replaces?' · Ersatz':''),['Auftrag '+order.wg+' · '+company.name+' · '+company.owner,company.street+' · '+company.city+' · '+company.phone+' · '+company.email]);
    if(a.replaces)pdf.callout('Diese Annahme ersetzt ausdrücklich das'+(a.replaces.signedAt?' am '+berlin(a.replaces.signedAt):' zuvor')+' unterschriebene Angebot.',red);
    const object=company.terms?.object??'Fahrzeug';heading('Kunde und '+object);
    for(const [label,value] of [['Kunde',[source.name,source.company].filter(Boolean).join(' · ')],['Anschrift',[source.address,source.city].filter(Boolean).join(', ')],['Kontakt',[source.phone,source.email].filter(Boolean).join(' · ')],[object,[source.vehicle,source.plate].filter(Boolean).join(' · ')],['Auftrag',order.wg]])field(label,value);
    heading('Vereinbarte Leistungen');
    pdf.tableHead('Leistung','Betrag');
    const lines=offer.lines??[{title:offer.services||'Vereinbarte Leistung',amountCents:offer.totalCents}];for(const line of lines)pdf.amountRow(line.title||'Leistung',linePriceLabel(line,euro),line.description);
    if(offer.discountCents)pdf.amountRow('Rabatt',euro(-offer.discountCents));pdf.totalRow('Gesamtfestpreis inklusive Umsatzsteuer',euro(offer.totalCents));paragraph(a.snapshot?.priceNote??priceNote,9,grey);
    const appointment=a.snapshot?.appointment;
    if(appointment){heading('Gemeinsam vereinbarter Termin');field('Beginn',berlin(appointment.start));field('Voraussichtlich fertig',berlin(appointment.end));field('Übergabe',appointment.delivery);if(appointment.location)field('Ort',appointment.location);paragraph(a.signature?'Angebot und dieser Termin wurden gemeinsam mit einer Kundenunterschrift bestätigt.':'Angebot und dieser Termin wurden gemeinsam vom Betreiber freigegeben.',9,grey);}
    heading('Annahme');
    const released=a.mode==='ohne Unterschrift freigegeben';
    field('Art und Zeitpunkt',(released?'Vom Betreiber ohne Kundenunterschrift freigegeben':a.mode==='vor Ort'?'Persönlich vor Ort angenommen':'Über den persönlichen Kundenzugang angenommen')+' am '+berlin(a.at));
    if(released){field('Grund der Betreiberfreigabe',a.release?.reason);field('Zeitpunkt der Betreiberfreigabe',berlin(a.release?.at??a.at));}
    field('Zahlungspflichtige Annahme',a.paymentObligation?(released?'Im Rahmen der Betreiberfreigabe erfasst':'Vom Kunden ausdrücklich bestätigt'):'Nicht gesondert bestätigt');
    field('Beginn vor Ablauf der Widerrufsfrist',a.immediateStart?(a.immediateStartText||'Vom Kunden ausdrücklich verlangt'):'Nicht verlangt');
    if(a.withdrawalText)field('Widerrufsbelehrung',a.withdrawalNotice?'Vor der Annahme angezeigt und bestätigt':'Vor der Annahme angezeigt');
    if(a.cancellationText)field('Termin- und Stornobedingungen','Vor der Annahme angezeigt');
    const sig=await signatureBytes(env,order,a.signature),label='Unterschrift Kunde'+(a.customerName?' · '+a.customerName:'');
    if(sig&&['image/png','image/jpeg'].includes(sig.mime))await pdf.signatureBox(label,sig.mime==='image/png'?await doc.embedPng(sig.bytes):await doc.embedJpg(sig.bytes));else{pdf.ensure(40);pdf.y-=8;paragraph(label,10);paragraph('Keine Unterschrift erfasst.',10,grey);}
    if(a.cancellationText){heading('Termin- und Stornobedingungen');paragraph(a.cancellationText,9);}
    if(a.withdrawalText){heading('Widerrufsbelehrung und Muster-Widerrufsformular');paragraph(a.withdrawalText,9);}
    if(a.snapshotHash){heading('Nachweis des angezeigten Angebots');paragraph(a.snapshotHash,8,grey);}
    pdf.finish();
    const bytes=await doc.save();return {bytes,filename:acceptanceFilename(order),sha256:digest(bytes)};
  }finally{rendering=false;}
}

export async function offerDownload(order,brand){
  const offer=order.acceptance?.snapshot?.offer??order.offer;
  need(offer,'Kein Angebot vorhanden.',404);
  const {PDFDocument,rgb,fontkit,setCharacterSpacing}=await import(libraryURL.href);
  const doc=await PDFDocument.create();doc.registerFontkit(fontkit);
  fontBytes??=await readFile(new URL('../dist/pdf/NotoSans.ttf',import.meta.url));
  const font=await doc.embedFont(fontBytes,{subset:true});
  const pdf=pdfLayout({doc,font,rgb,ops:{setCharacterSpacing},documentName:'Angebot',reference:order.wg,company:brand,synthetic:order.synthetic,testNotice:'Testangebot',slogan:false,wordmark:brand.name});
  doc.setTitle('Angebot · '+order.wg);doc.setAuthor(brand.name);
  pdf.newPage();pdf.title('Angebot',[brand.name,order.wg,order.source.name]);
  if(offer.expiresAt)pdf.field('Gültig bis',berlin(offer.expiresAt));
  pdf.tableHead('Leistung','Betrag');
  for(const line of offer.lines??[{title:offer.services||'Leistung',amountCents:offer.totalCents}])pdf.amountRow(line.title,linePriceLabel(line,euro),line.description);
  if(offer.discountCents)pdf.amountRow('Rabatt',euro(-offer.discountCents));
  pdf.totalRow('Gesamtpreis',euro(offer.totalCents));pdf.finish();
  return new Response(await doc.save(),{headers:{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="'+order.wg.replace(/[^A-Za-z0-9_-]/g,'_')+'-Angebot.pdf"'}});
}
