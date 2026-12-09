import {randomUUID} from 'node:crypto';
import {need} from '../../src/domain.mjs';
import {getOrder} from '../../src/worker.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';
import {normalizeVehicle,plateKey} from '../../src/customers.mjs';
import {hash} from '../qonto.mjs';

export async function miraRegistrationSchema(env){
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS mira_registration_actions(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, vehicle_id TEXT NOT NULL)').run();
}
function linked(env,id){
  return env.DB.sql.prepare(`SELECT c.id customerId,c.version customerVersion,c.synthetic,c.data customerData,
      v.id vehicleId,v.version vehicleVersion,v.data vehicleData
    FROM customer_orders l JOIN customers c ON c.id=l.customer_id
    LEFT JOIN vehicles v ON v.id=l.vehicle_id AND v.customer_id=c.id WHERE l.order_id=?`).get(id);
}
export async function registrationTarget(env,id,synthetic){
  const order=await getOrder(env,id);
  need(order.synthetic===synthetic&&!recordOperationIssue(order,'write'),'Auftrag nicht verfügbar.',404);
  const target=linked(env,id);
  need(target&&target.synthetic===Number(synthetic),'Bitte zuerst den passenden Kunden mit dem Auftrag verknüpfen.',409);
  const customer=JSON.parse(target.customerData),vehicle=target.vehicleId?JSON.parse(target.vehicleData):null;
  return {orderId:id,orderVersion:order.version,customerId:target.customerId,customerVersion:target.customerVersion,
    vehicleId:target.vehicleId,vehicleVersion:target.vehicleVersion,customerName:customer.name??'',vehicleLabel:vehicle?.label??''};
}
export function normalizeRegistration(input){
  const vin=String(input.vin??'').trim().toUpperCase();
  const firstRegistered=String(input.firstRegistered??'').trim();
  const date=new Date(firstRegistered+'T00:00:00Z');
  need(/^[A-HJ-NPR-Z0-9]{17}$/.test(vin),'Bitte die 17-stellige FIN anhand des Originals prüfen.');
  need(/^\d{4}-\d{2}-\d{2}$/.test(firstRegistered)&&Number.isFinite(+date)&&date.toISOString().slice(0,10)===firstRegistered&&
    firstRegistered>='1900-01-01'&&+date<=Date.now(),'Erstzulassung ist ungültig.');
  const holderName=input.holderName?.trim(),plate=input.plate?.trim(),make=input.make?.trim(),model=input.model?.trim();
  need(holderName&&plateKey(plate).length>=4&&make&&model,'Bitte Halter, Kennzeichen, Marke und Modell prüfen.');
  return {vin,firstRegistered,holderName,plate,make,model};
}
export async function applyRegistration(env,input,synthetic){
  const fields=normalizeRegistration(input);
  const fp=hash({scope:synthetic,...input});
  const db=env.DB.sql;
  db.exec('BEGIN IMMEDIATE');
  try{
    const prior=db.prepare('SELECT fingerprint,vehicle_id FROM mira_registration_actions WHERE id=?').get(input.requestId);
    if(prior){
      need(prior.fingerprint===fp,'Diese Mira-Aktion gehört zu einem anderen Fahrzeugdatensatz.',409);
      db.exec('COMMIT');return {ok:true,vehicleId:prior.vehicle_id,alreadyApplied:true};
    }
    const o=db.prepare('SELECT version,data,synthetic FROM orders WHERE id=?').get(input.orderId);
    need(o&&o.synthetic===Number(synthetic)&&!recordOperationIssue(JSON.parse(o.data),'write'),'Auftrag nicht verfügbar.',404);
    const target=linked(env,input.orderId);
    need(o.version===input.orderVersion&&target&&target.synthetic===Number(synthetic)&&target.customerId===input.customerId&&
      target.customerVersion===input.customerVersion&&target.vehicleId===(input.vehicleId??null)&&target.vehicleVersion===(input.vehicleVersion??null),
      'Auftrag, Kunde oder Fahrzeug wurde seit der Vorschau geändert.',409);
    const old=target.vehicleData?JSON.parse(target.vehicleData):{};
    need(!old.vin||String(old.vin).toUpperCase()===fields.vin,'Die FIN gehört zu einem anderen Fahrzeug. Bitte Zuordnung manuell prüfen.',409);
    const duplicate=db.prepare(`SELECT v.id FROM vehicles v JOIN customers c ON c.id=v.customer_id
      WHERE c.synthetic=? AND upper(json_extract(v.data,'$.vin'))=? AND v.id<>?`).get(Number(synthetic),fields.vin,target.vehicleId??'');
    need(!duplicate,'Die FIN ist bereits einem anderen Fahrzeug zugeordnet.',409);
    const at=new Date().toISOString(),data=normalizeVehicle({...fields,label:[fields.make,fields.model].join(' ')},old);
    data.holderName=fields.holderName;data.firstRegistered=fields.firstRegistered;
    if(target.vehicleId)data.history=[...(old.history??[]),{at,before:Object.fromEntries([...Object.keys(fields),'label'].map(key=>[key,old[key]??null]))}].slice(-50);
    const search=[data.plate,data.plateKey,data.label,data.make,data.model,data.color,data.vin].filter(Boolean).join(' ').toLowerCase();
    const id=target.vehicleId??randomUUID();
    if(target.vehicleId)db.prepare('UPDATE vehicles SET data=?,search=?,version=version+1,updated_at=? WHERE id=?').run(JSON.stringify(data),search,at,id);
    else{
      db.prepare('INSERT INTO vehicles(id,customer_id,data,search,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(id,target.customerId,JSON.stringify(data),search,at,at);
      db.prepare('UPDATE customer_orders SET vehicle_id=? WHERE order_id=?').run(id,input.orderId);
    }
    // A holder is not automatically the customer. The reviewed holder is stored with the vehicle.
    db.prepare('INSERT INTO mira_registration_actions VALUES(?,?,?)').run(input.requestId,fp,id);
    db.exec('COMMIT');
    return {ok:true,vehicleId:id};
  }catch(error){db.exec('ROLLBACK');throw error;}
}
