import {configuration,getOrder,protect,unprotect,websitePhotos} from '../src/worker.mjs';
import {findPackage,extras,vehicleClasses} from '../src/catalog.mjs';
import {assertCurrentRecordOperation,recordOperationIssue} from '../src/record-compat.mjs';

export const inquiryRecipient=(settings,origin)=>settings.inquiryRecipient??(origin==='https://panel.white-gloss.de'?'anfrage@white-gloss.de':'');
export function inquiryMessage(order,photos,origin){
  const s=order.source,pack=findPackage(s.packageId||s.package)?.name||s.package||s.requestedServices?.join(', ')||'Anfrage';
  const date=s.desiredDate?.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3.$2.$1');
  const slot=/^\d{4}-\d{2}-\d{2}T.*Z$/.test(s.timeWindow)&&Number.isFinite(Date.parse(s.timeWindow))?new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'}).format(new Date(s.timeWindow)):s.timeWindow;
  const values=[['Name',s.name],['Telefon',s.phone],['E-Mail',s.email],['Fahrzeug / Objekt',s.vehicle],['Klasse',vehicleClasses.find(c=>c.id===(s.classId||s.vehicleClass))?.label||s.vehicleClass],['Paket / Leistung',pack],['Leistungswünsche',s.requestedServices?.join(', ')],['Extras',(Array.isArray(s.extras)?s.extras:[s.extras]).filter(Boolean).map(id=>extras.find(e=>e.id===id)?.name??id).join(', ')],['Wunschtermin',[date,slot].filter(Boolean).join(' · ')],['Übergabe',s.pickupRequested||s.pickupCents>0?'Abholung & Rückgabe':s.delivery||order.appointment?.delivery],['Adresse',[s.address,s.city].filter(Boolean).join(', ')],['Kundenanmerkung',s.note],['Buchungsfotos',photos],['Auftrag im Panel',new URL('/#auftrag='+order.id,origin).href]];
  return {subject:('Neue Anfrage '+order.wg+' – '+s.name+' ('+pack+')').replace(/[\r\n]/g,' '),text:values.map(([k,v])=>k+': '+(v??'—')).join('\n\n')};
}
export function inquirySchema(env){
  return env.DB.prepare('CREATE TABLE IF NOT EXISTS inquiry_notifications(order_id TEXT PRIMARY KEY, payload TEXT, recipient TEXT, first_attempt INTEGER, next_attempt INTEGER NOT NULL DEFAULT 0, lease INTEGER NOT NULL DEFAULT 0)').run();
}
export async function deliverInquiryNotifications(env,orderId=null,now=Date.now()){
  const cfg=await configuration(env,['resendKey']),to=inquiryRecipient(cfg,env.PANEL_ORIGIN);
  const rows=(await env.DB.prepare("SELECT n.* FROM inquiry_notifications n JOIN jobs j ON j.id='inquiry-owner-'||n.order_id WHERE j.state IN ('queued','unknown','pending') AND n.lease<=? AND n.next_attempt<=? AND (? IS NULL OR n.order_id=?) ORDER BY j.created_at LIMIT 12").bind(now,now,orderId,orderId).all()).results;
  for(const row of rows){
    const id='inquiry-owner-'+row.order_id,at=new Date(now).toISOString();
    const status=(state,detail)=>env.DB.prepare('UPDATE jobs SET state=?,detail=?,updated_at=? WHERE id=?').bind(state,(row.recipient||to||'Empfänger fehlt')+' · '+detail,at,id).run();
    const claim=await env.DB.prepare("UPDATE inquiry_notifications SET lease=? WHERE order_id=? AND lease<=? AND next_attempt<=? AND EXISTS (SELECT 1 FROM jobs WHERE id=? AND state IN ('queued','unknown','pending'))").bind(now+60000,row.order_id,now,now,id).run();
    if(!claim.meta.changes)continue;
    let retryAt=now+60000;
    try{
      if(row.first_attempt&&now-row.first_attempt>=23*3600000){await status('unknown','Wiederholungsfrist abgelaufen. Versandstatus beim Anbieter prüfen.');retryAt=Number.MAX_SAFE_INTEGER;continue;}
      if(!to||!cfg.emailVerified||!cfg.sendApproved||!cfg.resendKey||!cfg.sender){await status(row.first_attempt?'unknown':'queued','Versand wartet auf Einrichtung.');continue;}
      const order=await getOrder(env,row.order_id);
      if(order.synthetic||recordOperationIssue(order,'send')||(row.recipient&&row.recipient!==to)){await status('failed','Auftrag oder Empfänger geändert.');continue;}
      let payload;
      if(row.payload)payload=await unprotect(env,row.payload);
      else{
        const photos=await env.DB.prepare("SELECT COUNT(*) n FROM assets WHERE order_id=? AND kind='booking' AND mime LIKE 'image/%'").bind(order.id).first();
        let count=photos.n;
        if(order.source.id){try{const remote=await websitePhotos(env,order.id);count=Math.max(count,remote.filter(p=>p.mime?.startsWith('image/')).length);}catch{count=count+' im Panel · Website-Anzahl noch offen';}}
        payload=JSON.stringify({from:cfg.sender,to:[to],...inquiryMessage(order,count,env.PANEL_ORIGIN)});
        await env.DB.prepare('UPDATE inquiry_notifications SET recipient=?,payload=? WHERE order_id=?').bind(to,await protect(env,payload),order.id).run();
      }
      const current=await configuration(env,['resendKey']);
      if(!current.sendApproved||!current.emailVerified||current.sender!==cfg.sender||current.resendKey!==cfg.resendKey||inquiryRecipient(current,env.PANEL_ORIGIN)!==to){await status(row.first_attempt?'unknown':'queued','Versandeinstellungen geändert.');continue;}
      await env.DB.prepare('UPDATE inquiry_notifications SET first_attempt=COALESCE(first_attempt,?) WHERE order_id=?').bind(now,order.id).run();
      await status('pending','Versand gestartet.');
      assertCurrentRecordOperation(env,order,'send');
      const result=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+cfg.resendKey,'Content-Type':'application/json','Idempotency-Key':id},body:payload});
      const data=await result.json().catch(()=>null);
      if(result.ok&&typeof data?.id==='string')await status('sent','Vom Versanddienst angenommen.');
      else await status(result.status===429||result.status>=500||result.ok?'unknown':'failed','Versanddienst HTTP '+result.status);
    }catch{await status('unknown','Annahme unbestätigt. Sicherer Wiederholungsversuch vorgemerkt.');}
    finally{await env.DB.prepare('UPDATE inquiry_notifications SET lease=0,next_attempt=? WHERE order_id=?').bind(retryAt,row.order_id).run();}
  }
}
