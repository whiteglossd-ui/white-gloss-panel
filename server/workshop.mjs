import {createHash,randomUUID} from 'node:crypto';
import {AppError,need,protocolValid} from '../src/domain.mjs';
import {protokollLeistungen,leistungenAbhaken} from '../src/protokoll.mjs';
import {assertRecordOperation} from '../src/record-compat.mjs';
import {authResponse,limited} from './auth.mjs';
import {inputFor} from './password-auth.mjs';
import {boundedPhotoBody,validatePhoto} from './order-media.mjs';

export const WORKSHOP_GRANT='workshop.operate';
const phases=['Gestartet','Wartet auf Partner','Fertig zur Endkontrolle'];
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const workshopVisible="synthetic=0 AND json_extract(data,'$.trash.deletedAt') IS NULL AND COALESCE(json_extract(data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized') AND status NOT IN ('Abgelehnt','Storniert','Abgelaufen')";
export function workshopSchema(env){
  env.DB.sql.exec(`CREATE TABLE IF NOT EXISTS workshop_photos(asset_id TEXT PRIMARY KEY REFERENCES assets(id), order_id TEXT NOT NULL REFERENCES orders(id), sha256 TEXT NOT NULL, UNIQUE(order_id,sha256));
    CREATE INDEX IF NOT EXISTS workshop_assignment ON orders(json_extract(data,'$.workshop.assignedTo')) WHERE synthetic=0;`);
}
function readOrder(env,id){
  need(uuid.test(id),'Auftrag nicht gefunden.',404);
  const row=env.DB.sql.prepare('SELECT * FROM orders WHERE id=? AND '+workshopVisible).get(id);
  need(row,'Auftrag nicht gefunden.',404);
  return {...JSON.parse(row.data),id:row.id,wg:row.wg,version:row.version,status:row.status,synthetic:false};
}
function writeOrder(env,order,version,actor,action){
  const at=new Date().toISOString();
  const result=env.DB.sql.prepare('UPDATE orders SET data=?,version=version+1,updated_at=?,actor=?,action=? WHERE id=? AND version=?')
    .run(JSON.stringify({...order,updatedAt:at}),at,actor,action,order.id,version);
  need(result.changes===1,'Der Auftrag wurde verändert. Bitte neu laden.',409);
}
export function workshopToday(env,who){
  return env.DB.sql.prepare(`SELECT id,wg AS title,COALESCE(json_extract(data,'$.workshop.status'),status) AS detail,version
    FROM orders WHERE ${workshopVisible} AND json_extract(data,'$.workshop.assignedTo')=? AND status NOT IN ('Erledigt','Bezahlt') ORDER BY updated_at DESC,id LIMIT 100`).all(who.id);
}
function photosOf(env,id){
  return env.DB.sql.prepare('SELECT asset_id as id FROM workshop_photos WHERE order_id=? ORDER BY rowid DESC LIMIT 160').all(id);
}
function workshopView(env,o){
  const w=o.workshop??{};
  return {id:o.id,title:o.wg,version:o.version,vehicle:o.source?.vehicle??'',plate:o.source?.plate??'',status:w.status??null,
    intake:w.intake??null,return:w.return??null,leistungen:protokollLeistungen(o),photos:photosOf(env,o.id),
    locked:Object.fromEntries(['intake','return'].map(kind=>[kind,Boolean(o[kind]?.customerSignature||o[kind]?.operatorSignature||o.pending?.[kind]?.content?.operatorSignature)]))};
}
export async function administerWorkshop(env,request,isOwner){
  need(isOwner,'Nur für den Betreiber.',403);
  const id=new URL(request.url).searchParams.get('id')??'';
  if(request.method==='GET'){
    const order=readOrder(env,id);
    const members=env.DB.sql.prepare("SELECT id,email FROM team_accounts WHERE enabled=1 AND EXISTS(SELECT 1 FROM json_each(permissions) WHERE value=?) ORDER BY email").all(WORKSHOP_GRANT);
    return authResponse({assignedTo:order.workshop?.assignedTo??null,version:order.version,members});
  }
  need(request.method==='POST','Methode nicht erlaubt.',405);
  const input=await inputFor(env,request),order=readOrder(env,id);
  need(Object.keys(input).every(key=>['assignedTo','version'].includes(key))&&input.version===order.version,'Auftragsstand wurde geändert.',409);
  const selected=input.assignedTo;
  if(selected!==null){
    need(typeof selected==='string'&&uuid.test(selected)&&env.DB.sql.prepare("SELECT 1 FROM team_accounts WHERE id=? AND enabled=1 AND EXISTS(SELECT 1 FROM json_each(permissions) WHERE value=?)").get(selected,WORKSHOP_GRANT),'Werkstattzugang nicht gefunden.',404);
  }
  order.workshop={...order.workshop,assignedTo:selected};writeOrder(env,order,order.version,'owner','Werkstattzuweisung geändert');
  return authResponse({ok:true});
}
export async function handleWorkshop(env,request,identity,match){
  const [,id,kind,assetId]=match;
  const authorize=()=>{
    const member=identity();need(member.permissions.includes(WORKSHOP_GRANT),'Werkstattzugriff nicht freigegeben.',403);
    const order=readOrder(env,id);
    need(order.workshop?.assignedTo===member.id,'Auftrag nicht gefunden.',404);
    assertRecordOperation(order,'read');
    return {order,member};
  };
  if(request.method==='GET'){
    const {order}=authorize();
    if(!kind)return authResponse(workshopView(env,order));
    need(kind==='photo'&&assetId&&uuid.test(assetId),'Foto nicht gefunden.',404);
    const row=env.DB.sql.prepare('SELECT a.mime FROM workshop_photos p JOIN assets a ON a.id=p.asset_id WHERE p.order_id=? AND p.asset_id=?').get(id,assetId);
    need(row&&env.BUCKET,'Foto nicht gefunden.',404);
    const file=await env.BUCKET.get(assetId);authorize();need(file,'Foto nicht gefunden.',404);
    return new Response(file.body,{headers:{'Content-Type':row.mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  need(request.method==='POST'&&!assetId&&kind,'Methode nicht erlaubt.',405);
  if(kind==='photo'){
    const {order,member}=authorize();assertRecordOperation(order,'upload');
    need(request.headers.get('origin')===env.PANEL_ORIGIN,'Ungültiger Ursprung.',403);
    need(env.BUCKET,'Fotospeicher fehlt.',503);
    need(!await limited(env,'workshop-photo:'+member.id,Date.now(),120),'Zu viele Uploads.',429);
    const mime=request.headers.get('content-type'),bytes=await boundedPhotoBody(request);
    validatePhoto(bytes,mime);
    const sha=createHash('sha256').update(bytes).digest('hex');
    const lookup=()=>env.DB.sql.prepare('SELECT asset_id FROM workshop_photos WHERE order_id=? AND sha256=?').get(id,sha);
    authorize();const existing=lookup();if(existing)return authResponse({id:existing.asset_id});
    const asset=randomUUID();await env.BUCKET.put(asset,bytes,{httpMetadata:{contentType:mime}});
    try{
      const latest=authorize();assertRecordOperation(latest.order,'upload');
      const duplicate=lookup();if(duplicate){await env.BUCKET.delete(asset);return authResponse({id:duplicate.asset_id});}
      need(photosOf(env,id).length<160,'Fotoobergrenze für diesen Auftrag erreicht.',409);
      const db=env.DB.sql;db.exec('BEGIN IMMEDIATE');
      try{
        db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').run(asset,id,'photo',mime,sha,bytes.length,new Date().toISOString());
        db.prepare('INSERT INTO workshop_photos VALUES(?,?,?)').run(asset,id,sha);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
    }catch(error){await env.BUCKET.delete(asset).catch(()=>{});throw error;}
    return authResponse({id:asset});
  }
  const input=await inputFor(env,request,150000),{order,member}=authorize();
  need(input.version===order.version,'Der Auftrag wurde verändert. Bitte neu laden.',409);
  order.workshop={...order.workshop};
  if(kind==='status'){
    assertRecordOperation(order,'note');need(phases.includes(input.status),'Unbekannte Werkstattphase.');
    order.workshop.status=input.status;
  }else if(kind==='intake'||kind==='return'){
    assertRecordOperation(order,kind);
    const current=order[kind],pending=order.pending?.[kind]?.content;
    need(!current?.customerSignature&&!current?.operatorSignature&&!pending?.operatorSignature,'Das unterschriebene Protokoll bleibt unverändert.',409);
    const p=input.protocol;
    need(p&&typeof p==='object'&&!Array.isArray(p),'Protokoll fehlt.');
    const {plate,at,mileage,keys,fuel,condition,checklist,checklistNote,notes,damages,paint,photos,photoPreviews,services,openPoints,workComplete,leistungenErledigt}=p,leistungen=protokollLeistungen(order);
    const valid=protocolValid({plate,at,mileage,keys,fuel,condition,checklist,checklistNote,notes,damages,paint,photos,photoPreviews,services,openPoints,workComplete,leistungen:kind==='return'?leistungenAbhaken(leistungen,leistungenErledigt):leistungen},kind,new Set(photosOf(env,id).map(photo=>photo.id)));
    order.workshop[kind]={...valid,savedAt:new Date().toISOString()};
  }else throw new AppError('Werkstattaktion nicht gefunden.',404);
  writeOrder(env,order,order.version,'staff:'+member.id,'Werkstatt: '+(kind==='status'?input.status:kind==='intake'?'Annahmeentwurf':'Rückgabeentwurf'));
  return authResponse(workshopView(env,readOrder(env,id)));
}
