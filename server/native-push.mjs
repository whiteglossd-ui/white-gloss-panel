import {createHash,createSign,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {protect,unprotect} from '../src/worker.mjs';
import {need} from '../src/domain.mjs';
import {REMEMBER_DEVICE_MS} from './auth.mjs';

const labels={website:'Neue Anfrage',businessInquiry:'Neue Fahrzeuganfrage',chat:'Neue Kundennachricht',whatsapp:'Neue WhatsApp-Nachricht',mail:'Neue E-Mail',appointment:'Terminerinnerung',task:'Aufgabe fällig',test:'Testmeldung vom White-Gloss Panel'};
const sha=value=>createHash('sha256').update(value).digest('hex');
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
let cached;
async function sendFcm(token,data){
  const path=process.env.WG_FCM_CREDENTIALS_FILE;
  if(!path)throw Error('FCM nicht eingerichtet');
  const account=JSON.parse(await readFile(path,'utf8'));
  if(!/^[a-z][a-z0-9-]{4,60}$/.test(account.project_id))throw Error('Projektkennung fehlt');
  const now=Math.floor(Date.now()/1000);
  if(!cached||cached.project!==account.project_id||cached.until<=now+60){
    const base=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
    const audience='https://oauth2.googleapis.com/token';
    const claim=base({alg:'RS256',typ:'JWT'})+'.'+base({iss:account.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:audience,iat:now,exp:now+3600});
    const signature=createSign('RSA-SHA256').update(claim).sign(account.private_key,'base64url');
    const auth=await fetch(audience,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:claim+'.'+signature})});
    if(!auth.ok)throw Error('FCM-Anmeldung fehlgeschlagen');
    const result=await auth.json();
    if(!result.access_token)throw Error('FCM-Token fehlt');
    cached={project:account.project_id,until:now+Number(result.expires_in),token:result.access_token};
  }
  const response=await fetch('https://fcm.googleapis.com/v1/projects/'+account.project_id+'/messages:send',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
    headers:{Authorization:'Bearer '+cached.token,'Content-Type':'application/json'},
    body:JSON.stringify({message:{token,data,android:{priority:data.kind==='mail'?'NORMAL':'HIGH',ttl:'3600s',restricted_package_name:'de.whitegloss.werkstatt.panelnext'}}})});
  if(response.ok)return 'accepted';
  const failure=await response.json().catch(()=>({}));
  if(failure.error?.details?.some(item=>item.errorCode==='UNREGISTERED'))return 'expired';
  if(response.status===401)cached=null;
  throw Error('FCM-Versand fehlgeschlagen');
}

export async function nativeSchema(env){
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS android_push(id TEXT PRIMARY KEY,token TEXT NOT NULL,session TEXT NOT NULL,last_test INTEGER NOT NULL DEFAULT 0)').run();
}
export async function nativeDelivery(env,kind,route,only=null){
  const result={sent:0,failed:0,removed:0};
  if(!labels[kind])return result;
  const now=Date.now();
  const rows=(await env.DB.prepare(`SELECT a.*,s.email FROM android_push a JOIN auth_sessions s ON s.hash=a.session
    WHERE s.expires_at>? AND s.last_at+CASE WHEN EXISTS(SELECT 1 FROM auth_session_preferences p WHERE p.session_hash=s.hash AND p.remember=1) THEN ? ELSE ? END>?
    AND (? IS NULL OR a.id=?) LIMIT 20`).bind(now,REMEMBER_DEVICE_MS,4*3600000,now,only,only).all()).results;
  const event=randomUUID();
  await Promise.all(rows.map(async row=>{
    if(sha(row.email)!==env.OWNER_EMAIL_SHA256)return;
    try{
      const data={kind,event,title:labels[kind],route,device:row.id};
      const status=await (env.NATIVE_PUSH_SEND??sendFcm)(await unprotect(env,row.token),data);
      if(status==='expired'){await env.DB.prepare('DELETE FROM android_push WHERE id=? AND session=?').bind(row.id,row.session).run();result.removed++;}
      else if(status==='accepted')result.sent++;
      else result.failed++;
    }catch{result.failed++;}
  }));
  return result;
}
export async function nativeRequest(env,action,body,session){
  need(typeof body.token==='string'&&/^[a-zA-Z0-9_:\-]{32,4096}$/.test(body.token),'Gerätekennung ungültig.');
  const id=sha(body.token);
  if(action==='register'){
    if(!process.env.WG_FCM_CREDENTIALS_FILE&&!env.NATIVE_PUSH_SEND)return json({error:'Android-Push ist serverseitig noch nicht eingerichtet.'},503);
    await env.DB.prepare('DELETE FROM android_push WHERE NOT EXISTS(SELECT 1 FROM auth_sessions s WHERE s.hash=android_push.session AND s.expires_at>?)').bind(Date.now()).run();
    const existing=await env.DB.prepare('SELECT id FROM android_push WHERE id=?').bind(id).first();
    if(!existing)need(Number((await env.DB.prepare('SELECT COUNT(*) AS n FROM android_push').first()).n)<20,'Gerätelimit erreicht.',409);
    await env.DB.prepare('INSERT INTO android_push(id,token,session) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET session=excluded.session,token=excluded.token').bind(id,await protect(env,body.token),session).run();
    return json({registered:true});
  }
  if(action==='delete'){
    await env.DB.prepare('DELETE FROM android_push WHERE id=? AND session=?').bind(id,session).run();
    return json({registered:false});
  }
  need(action==='test','Unbekannte Aktion.',404);
  const updated=await env.DB.prepare('UPDATE android_push SET last_test=? WHERE id=? AND session=? AND last_test<?').bind(Date.now(),id,session,Date.now()-10000).run();
  need(updated.meta.changes>0,'Gerät registrieren oder zehn Sekunden warten.',409);
  const result=await nativeDelivery(env,'test','/#overview',id);
  return json({accepted:result.sent===1},result.sent===1?200:502);
}
