import {createHash,randomUUID} from 'node:crypto';
import {publicWebsiteSnapshot} from '../src/website-catalog.mjs';
import {industryTerms} from '../src/company.mjs';
import {berlinISO,need} from '../src/domain.mjs';
import {normalizeAssessment,pickupSeedLine} from '../src/assessment.mjs';
import {packageMinutes,websiteServicePrices} from '../src/catalog.mjs';
import {createOrder,readServicePrices,settings} from '../src/worker.mjs';
import {busyIntervals} from './mira/skills/calendar-busy.mjs';
import {limited} from './auth.mjs';
import {ensureWebsiteReceipt} from './website-receipts.mjs';

export async function bookingCatalog(env){
  const snapshot=await publicWebsiteSnapshot(env),config=await settings(env),{prices}=await readServicePrices(env);
  const profile=config.miraSkills?.profile??'automotive',brand=snapshot.settings;
  // Texte kommen aus der übertragenen Katalogfassung. Deren Preise sind eingefroren, deshalb gilt für feste Leistungen der aktuelle Preis.
  const services=snapshot.services.map(s=>({id:s.id,name:s.name,summary:s.summary,price:prices[s.catalogId]??websiteServicePrices[s.catalogId]??s.priceCents,from:s.priceFrom,
    duration:s.duration,minutes:packageMinutes[s.catalogId]??null,addons:s.addons??[]}));
  return {brand:{name:brand.name,logo:brand.logo,color:brand.brandColor,website:brand.website,privacy:brand.privacyPath,imprint:brand.imprintPath},
    profile,terms:industryTerms(profile),services};
}
const dateKey=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'});
async function available(env,day,minutes){
  need(/^20\d\d-\d\d-\d\d$/.test(day)&&day>=dateKey.format(new Date())&&day<=dateKey.format(new Date(Date.now()+180*86400000)),'Bitte einen Tag in den nächsten sechs Monaten wählen.');
  const first=berlinISO(day+'T08:00'),last=berlinISO(day+'T18:00');
  need(dateKey.format(new Date(first))===day,'Datum ist ungültig.');
  const endTime=Date.parse(last),length=minutes*60000,periods=await busyIntervals(env,false,first,new Date(endTime+length).toISOString());
  const config=await settings(env);
  if(config.calendarOAuth){
    need(config.calendarVerified&&config.calendarReadApproved&&config.calendarId,'Der Wunschtermin kann zurzeit nicht zuverlässig geprüft werden.',503);
    const confirmed=await env.operations.validateAppointment(env,{appointment:{start:first,end:new Date(endTime+length).toISOString()}},{preview:true,intervals:periods});
    need(confirmed==='clear','Der Kalender muss zuerst erneut verbunden werden.',503);
  }
  const slots=[];
  for(let time=Date.parse(first);time<endTime;time+=1800000){
    if(time<Date.now()||(minutes<=600&&time+length>endTime))continue;
    if(!periods.some(p=>Date.parse(p.start)<time+length&&Date.parse(p.end)>time))slots.push(new Date(time).toISOString());
  }
  return slots;
}
const field=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
export async function publicBooking(env,request){
  const url=new URL(request.url);
  if(url.pathname==='/book'&&request.method==='GET')return env.ASSETS.fetch(new Request(new URL('/book.html',url)));
  const ip=(request.headers.get('x-forwarded-for')??'unknown').slice(0,80);
  if(url.pathname==='/api/book/slots')need(!await limited(env,'public-slots:'+ip,Date.now(),120),'Bitte später erneut versuchen.',429);
  const catalog=await bookingCatalog(env);
  if(request.method==='GET'&&url.pathname==='/api/book/catalog')return Response.json(catalog);
  const service=id=>{const s=catalog.services.find(s=>s.id===id);need(s,'Leistung ist nicht verfügbar.',404);return s;};
  if(request.method==='GET'&&url.pathname==='/api/book/slots'){
    const s=service(url.searchParams.get('service'));return Response.json({slots:await available(env,url.searchParams.get('day'),s.minutes??30)});
  }
  need(request.method==='POST'&&url.pathname==='/api/book','Buchungsweg nicht verfügbar.',405);
  need(request.headers.get('origin')===env.PANEL_ORIGIN&&request.headers.get('content-type')?.startsWith('application/json'),'Ungültiger Buchungsursprung.',403);
  need(!await limited(env,'public-book:'+ip,Date.now(),12),'Zu viele Anfragen. Bitte später erneut versuchen.',429);
  const max=3*1024*1024;
  need(request.body&&Number(request.headers.get('content-length'))<=max,'Buchung zu groß.',413);
  const reader=request.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();need(false,'Buchung zu groß.',413);}chunks.push(value);}}finally{reader.releaseLock();}
  let input;try{input=JSON.parse(Buffer.concat(chunks).toString());}catch{need(false,'Buchungsdaten sind ungültig.');}
  need(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input?.requestId??''),'Buchungskennung fehlt.');
  const fingerprint=createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const previous=await env.DB.prepare('SELECT r.fingerprint,o.wg FROM public_booking_requests r JOIN orders o ON o.id=r.order_id WHERE r.id=?').bind(input.requestId).first();
  if(previous){need(previous.fingerprint===fingerprint,'Diese Buchungskennung wurde bereits verwendet.',409);return Response.json({reference:previous.wg});}
  const s=service(input?.service),name=field(input.name,120),email=field(input.email,160).toLowerCase(),object=field(input.object,180);
  need(name.length>=2&&object&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&input.privacy===true,'Bitte Kontaktdaten, Objekt und Datenschutz prüfen.');
  need(Array.isArray(input.addons)&&input.addons.length<=s.addons.length&&input.addons.every(v=>s.addons.includes(v)),'Zusatzleistung ungültig.');
  const day=input.day;
  need(typeof day==='string'&&/^20\d\d-\d\d-\d\d$/.test(day)&&day>=dateKey.format(new Date())&&
    Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day,'Bitte wähle einen Wunschtag ab heute.');
  // Ein Wunschtag reserviert weder einen Zeitraum noch einen Kalendereintrag.
  const id=randomUUID(),extra=[];
  extra.push(env.DB.prepare('INSERT INTO public_booking_requests(id,fingerprint,order_id) VALUES(?,?,?)').bind(input.requestId,fingerprint,id));
  const source={name,email,phone:field(input.phone,50),vehicle:object,vehicleClass:field(input.category,80),address:field(input.address,400),note:field(input.note,1800),
    package:s.name,amountCents:s.price??0,pickupCents:0,extras:[...new Set(input.addons)],desiredDate:day,timeWindow:'',
    bookingServiceId:s.id,reviewConsent:input.reviewConsent===true,retentionConsent:input.retentionConsent===true,requestKind:'booking',intakeVersion:1,pickupRequested:catalog.profile==='automotive'&&input.pickup===true,requestedServices:[s.name]};
  need(Array.isArray(input.photos)&&input.photos.length<=3,'Höchstens drei Fotos auswählen.');
  const staged=[];
  try{
    for(const encoded of input.photos){
      need(typeof encoded==='string'&&encoded.length<=1000000,'Foto ist zu groß.');
      let bytes=Buffer.from(encoded,'base64');
      need(bytes.length>30&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217,'Bitte ein JPEG-Foto auswählen.');
      try{const {compressGeminiPhoto}=await import('./ai/image-compression.mjs');bytes=await compressGeminiPhoto(bytes,'image/jpeg');}
      catch{need(false,'Das hochgeladene Foto ist beschädigt.');}
      const key=randomUUID();await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'image/jpeg'}});staged.push(key);
      extra.push(env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(key,id,'booking','image/jpeg',createHash('sha256').update(bytes).digest('hex'),bytes.length,new Date().toISOString()));
    }
    const order=await createOrder(env,source,false,{id,extra,notifyInquiry:true,action:'Online-Buchungsanfrage',prepare:o=>({...o,assessment:normalizeAssessment({lines:[{id:'service',kind:'custom',title:s.name,
      description:s.from?'Preisindikation ab · endgültiger Preis nach Prüfung':'',amountCents:source.amountCents},
      ...source.extras.map((title,i)=>({id:'extra-'+i,kind:'custom',title,description:'Zusatzleistung angefragt · Preis prüfen',amountCents:0})),
      // Die Adresse ist freier Text: Ob die Abholung dort kostenlos ist, entscheidet der Betrieb. Bis dahin bleibt der Preis offen.
      ...(source.pickupRequested?[pickupSeedLine(source.address,0,true)]:[])],pricesReviewed:false})})});
    staged.length=0;
    await Promise.allSettled([ensureWebsiteReceipt(env,order),env.deliverInquiry?.(order.id)]);
    return Response.json({reference:order.wg},{status:201});
  }finally{await Promise.all(staged.map(key=>env.BUCKET.delete(key)));}
}
