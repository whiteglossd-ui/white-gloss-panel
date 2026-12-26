import {readFile} from 'node:fs/promises';
import {digest} from './auth.mjs';
import {need,berlin,paintSummary} from '../src/domain.mjs';
import {soilingLevels,intakeChecks,retiredIntakeChecks} from '../src/catalog.mjs';
import {leistungsArten,schluesselWege,paintFinding,PAINT_THIN,PAINT_THICK} from '../src/protokoll.mjs';
import {pdfLayout,embedLogo} from './pdf-layout.mjs';
let rendering=false,fontBytes;
const libraryURL=new URL('../dist/pdf/library.mjs',import.meta.url);
const filename=(order,kind)=>order.wg.replace(/[^A-Za-z0-9_-]/g,'_')+'-'+(kind==='intake'?'Annahmeprotokoll':'Rueckgabeprotokoll')+'.pdf';
export const protocolFilename=filename;
// Zustandsfotos dürfen auch aus der Anfrage oder dem Medienbereich des Auftrags stammen.
const assetKinds=kind=>kind==='photo'?['photo','booking','gallery']:[kind];
export async function protocolAsset(env,order,id,kind){
  const kinds=assetKinds(kind),row=await env.DB.prepare('SELECT * FROM assets WHERE id=? AND order_id=? AND kind IN ('+kinds.map(()=>'?').join(',')+')').bind(id,order.id,...kinds).first();need(row,'Protokollaufnahme fehlt oder gehört zu einem anderen Auftrag.',409);
  const file=await env.BUCKET.get(id);need(file&&digest(file.body)===row.hash,'Protokollaufnahme ist nicht mehr vollständig gespeichert.',409);return {...row,bytes:file.body};
}
const paintNote=reading=>reading.values.length===1||reading.option||reading.note?[{duenn:'dünner Lack',dick:'möglicherweise nachlackiert'}[reading.values.length===1?paintFinding(reading.values[0]):''],reading.option?'besprochen: '+reading.option:'',reading.note].filter(Boolean).map(text=>' · '+text).join(''):'';
export async function protocolDocument(env,order,kind){
  need(['intake','return'].includes(kind),'Unbekanntes Protokoll.');const p=order[kind];
  need(p&&p.business,'Gespeichertes Protokoll mit Betriebsdaten erforderlich.',409);
  need(!rendering,'Ein anderes PDF wird gerade erstellt. Bitte kurz erneut versuchen.',429);rendering=true;
  try{
    const {PDFDocument,rgb,fontkit,setCharacterSpacing}=await import(libraryURL.href),doc=await PDFDocument.create();doc.registerFontkit(fontkit);
    fontBytes??=await readFile(new URL('../dist/pdf/NotoSans.ttf',import.meta.url));const font=await doc.embedFont(fontBytes,{subset:true});
    const title=kind==='intake'?'Fahrzeugannahme':'Fahrzeugrückgabe';
    doc.setTitle(title+' · '+order.wg);doc.setAuthor(p.business.name+' · '+p.business.owner);doc.setSubject('Persönlich geprüftes Fahrzeugprotokoll mit beiden Unterschriften');const stamp=new Date(p.at??p.savedAt??Date.now());doc.setCreationDate(stamp);doc.setModificationDate(new Date(p.savedAt??stamp));
    const pdf=pdfLayout({doc,font,rgb,ops:{setCharacterSpacing},documentName:kind==='intake'?'Annahmeprotokoll':'Rückgabeprotokoll',reference:order.wg,company:p.business,synthetic:order.synthetic,testNotice:'TEST · Kein echtes Kundenprotokoll',logo:await embedLogo(doc)});
    const {paragraph,heading,field}=pdf,{muted:grey,red}=pdf.colors;
    pdf.newPage();pdf.title(title+'protokoll'+(p.replaces?' · Ersatz':''),['Auftrag '+order.wg+' · '+p.business.name+' · '+p.business.owner,p.business.street+' · '+p.business.city+' · '+p.business.phone+' · '+p.business.email]);
    if(p.replaces)pdf.callout('Dieses Protokoll ersetzt ausdrücklich das'+(p.replaces.signedAt?' am '+berlin(p.replaces.signedAt):' zuvor')+' unterschriebene Protokoll. Die frühere Fassung bleibt in der Kundenakte erhalten.',red);
    if(!p.customerSignature)pdf.callout('Noch nicht vom Kunden unterschrieben.',red);
    const shown=value=>value===null||value===undefined||value===''?'—':String(value),leistungen=p.leistungen??[];
    if(leistungen.length){
      heading(kind==='return'?'Ausgeführte Leistungen':'Leistungen');
      if(p.leistungenOffen)paragraph('Das Angebot war bei diesem Protokoll noch nicht bestätigt.',9,grey);
      for(const leistung of leistungen){paragraph('• '+leistung.name+' · '+leistungsArten[leistung.art]+(kind==='return'&&leistung.art!=='offen'?' · '+(leistung.erledigt===true?'ausgeführt':'noch offen'):''));if(leistung.umfang?.length)paragraph(leistung.umfang.join(' · '),9,grey);}
    }
    if(kind==='return'){
      if(!leistungen.length)heading('Ausgeführte Leistungen');
      if(p.services||!leistungen.length)paragraph((leistungen.length?'Weitere Arbeiten: ':'')+shown(p.services));
      field('Arbeitsabschluss',p.workComplete?'Arbeiten ausdrücklich als abgeschlossen bestätigt':'Nicht bestätigt');field('Offene Punkte',p.openPoints||'Keine angegeben');
    }
    heading('Fahrzeug und Übergabe');
    for(const [label,value] of [['Kunde',p.customerName||p.customer],['Betriebsvertreter',p.operatorName],['Fahrzeug',p.vehicle],['Kennzeichen',p.plate],['Datum und Uhrzeit (Europe/Berlin)',p.at?berlin(p.at):''],['Übergabeort',p.location],['Übergabeart',p.delivery],['Kilometerstand',p.mileage===null||p.mileage===undefined?'':p.mileage+' km'],['Übergebene Schlüssel',p.keys],['Tank- bzw. Ladestand',p.fuel===null||p.fuel===undefined?'':p.fuel+' %'],...[['Verschmutzung innen',soilingLevels[p.soilingInside]],['Verschmutzung außen',soilingLevels[p.soilingOutside]]].filter(([,grad])=>grad)])field(label,shown(value));
    const checks=[...intakeChecks,...retiredIntakeChecks].filter(([key])=>p.checklist?.[key]).map(([,label])=>'• '+label);if(checks.length||p.checklistNote){heading('Checkliste');for(const line of checks)paragraph(line);if(p.checklistNote)paragraph(p.checklistNote);}
    heading('Dokumentierter Zustand');paragraph(shown(p.condition));if(p.notes){heading('Hinweise');paragraph(p.notes);}
    if(p.damages?.length){heading('Schäden und Auffälligkeiten');p.damages.forEach((d,index)=>paragraph((index+1)+'. '+[d.area,d.kind,d.size].filter(Boolean).join(' · ')+(d.note?' — '+d.note:'')+(d.photo?' (Foto in der Kundenakte)':'')));}
    if(p.paint?.readings?.length||p.paint?.notes){heading('Lackschichtdicke (µm)');if(p.paint.device)field('Messgerät',p.paint.device);for(const reading of p.paint.readings??[]){const summary=paintSummary(reading.values);paragraph((reading.panel||'Bauteil')+': '+(reading.values.length?reading.values.join(' / ')+' µm'+(reading.values.length>1&&summary?' · Ø '+summary.average+' · min '+summary.min+' · max '+summary.max:'')+paintNote(reading):'—'),10);}if(p.paint.notes)paragraph(p.paint.notes,9,grey);paragraph('Richtwerte: Werkslackierung meist etwa 80–180 µm. Besprochen werden Werte unter '+PAINT_THIN+' µm (dünner Lack) und über '+PAINT_THICK+' µm (möglicherweise nachlackiert). Die Messung ersetzt kein Gutachten.',8,grey);}
    if(p.customerAbsent===true){heading(p.vorab?'Kontaktlose Übergabe':'Digitale Übergabeerlaubnis');if(p.keyMethod)field('Schlüsselübergabe',shown(schluesselWege[p.keyMethod]??p.keyMethod));if(p.keyLocation)field('Schlüsselübergabe- / Ablageort',p.keyLocation);if(!p.vorab||p.recipientName)field(p.vorab?'Beteiligte Person':'Übergabeberechtigte Person',shown(p.recipientName));if(p.recipientContact)field('Kontakt',p.recipientContact);if(p.handoverNote)field('Hinweis zur Übergabe',p.handoverNote);if(!p.vorab&&p.handoverOperatorOnly===true)paragraph('Der Kunde hat vorab im Kundenportal bestätigt, dass der Schlüssel wie angegeben bereitliegt und dass allein White Gloss das Übergabeprotokoll ausfüllt.',9,grey);if(!p.vorab&&p.handoverAuthorizationHash)paragraph('Die Übergabe- und Schlüsselregelung wurde vom Kunden vorab im Kundenportal unterschrieben. Der Nachweis ist in der Kundenakte gespeichert.',9,grey);field('Dokumentversion',shown(p.authorizationVersion));paragraph(p.authorizationText);}
    if(p.bestaetigung?.punkte?.length){heading(p.vorab?'Vom Kunden vorab bestätigt':'Bestätigung mit der Unterschrift');for(const punkt of p.bestaetigung.punkte)paragraph('• '+punkt);}
    heading('Persönliche Bestätigung');
    if(p.vorab)paragraph('Kontaktlose Übergabe. Der Kunde hat am '+berlin(p.vorab.at)+' vorab digital im Kundenzugang unterschrieben. Der Betrieb hat dieses Protokoll'+(p.operatorSignedAt?' am '+berlin(p.operatorSignedAt):'')+' ausgefüllt und unterschrieben.');
    else{if(p.customerAbsent===true)paragraph('Kunde nicht vor Ort. Der Betrieb hat diese Fassung'+(p.operatorSignedAt?' am '+berlin(p.operatorSignedAt):'')+' unterschrieben und zur persönlichen Prüfung durch den Kunden bereitgestellt.');paragraph(p.customerSignature?(p.signedRemotely?'Der Kunde hat dieses Protokoll über seinen persönlichen Zugang geprüft und unterschrieben.':'Das angezeigte Protokoll wurde persönlich geprüft und unterschrieben.')+(p.signedAt?' Unterschrieben am '+berlin(p.signedAt)+'.':''):'Dieses Protokoll ist noch nicht vom Kunden unterschrieben.');}
    for(const [label,id,name] of [[p.vorab?'Kunde (vorab digital)':'Kunde',p.customerSignature,p.customerName],['Betrieb',p.operatorSignature,p.operatorName]]){
      if(!id){pdf.ensure(30);paragraph(label+' · '+(name||'—')+' · keine Unterschrift',10,grey);continue;}
      const asset=await protocolAsset(env,order,id,'signature');need(['image/png','image/jpeg'].includes(asset.mime),'Unterschrift kann nicht als PDF dargestellt werden.',409);await pdf.signatureBox(label+' · '+(name||'—'),asset.mime==='image/png'?await doc.embedPng(asset.bytes):await doc.embedJpg(asset.bytes));
    }
    const photos=p.photos??[];if(photos.length){heading('Zustandsfotos');paragraph('Die Originalaufnahmen bleiben zusätzlich geschützt in der Kundenakte gespeichert.',9,grey);}
    for(let index=0;index<photos.length;index++){
      const original=await protocolAsset(env,order,photos[index],'photo'),previewId=p.photoPreviews?.[original.id],image=previewId?await protocolAsset(env,order,previewId,'photo'):original;
      need(['image/png','image/jpeg'].includes(image.mime),'Für dieses Foto fehlt die PDF-Vorschau. Das Original bleibt geschützt gespeichert.',409);
      const img=image.mime==='image/png'?await doc.embedPng(image.bytes):await doc.embedJpg(image.bytes),height=img.height*Math.min(504/img.width,240/img.height);
      pdf.ensure(height+56);paragraph('Aufnahme '+(index+1),11);pdf.photo(img,504,240);paragraph('Original-Prüfsumme: '+original.hash,7,grey);pdf.y-=9;
    }
    if(p.snapshotHash){heading('Protokollnachweis');paragraph(p.snapshotHash,8,grey);}
    if(p.customerSnapshotHash){paragraph('Nachweis der vom Kunden angezeigten Fassung: '+p.customerSnapshotHash,8,grey);}
    pdf.finish();
    const bytes=await doc.save();need(bytes.byteLength<=25*1024*1024,'Protokoll-PDF ist für den E-Mail-Anhang zu groß.',413);return {bytes,filename:filename(order,kind),sha256:digest(bytes),snapshotHash:p.snapshotHash??null};
  }finally{rendering=false;}
}
