// Partneraufträge: Ein Partner sieht nur, was Lars ihm zuteilt: Auto, Leistung und Hinweis. Keine Kundendaten, keine Preise, keine Fotos.
import {randomUUID} from 'node:crypto';
import {need} from '../src/domain.mjs';
import {authResponse} from './auth.mjs';
import {inputFor} from './password-auth.mjs';
import {jetzt,protokoll} from './ki-zentrale-speicher.mjs';

export const PARTNER_GRANT='partner.auftrag';
export const PARTNER_PFAD='/api/team-work/partner';
const partner=env=>env.DB.sql.prepare("SELECT id,email FROM team_accounts WHERE enabled=1 AND EXISTS(SELECT 1 FROM json_each(permissions) WHERE value=?) ORDER BY email").all(PARTNER_GRANT);
export async function partnerStand(env){
  const auftraege=(await env.DB.prepare('SELECT p.*,o.wg,a.email FROM kz_partnerauftraege p JOIN orders o ON o.id=p.order_id LEFT JOIN team_accounts a ON a.id=p.account_id ORDER BY p.geaendert_am DESC LIMIT 100').all()).results
    .map(row=>({id:row.id,auftrag:row.order_id,nummer:row.wg,partner:row.email??'Zugang entfernt',leistung:row.leistung,fahrzeug:row.fahrzeug,hinweis:row.hinweis,status:row.status,rueckmeldung:row.rueckmeldung,geaendert:row.geaendert_am}));
  return {partner:partner(env).map(row=>({id:row.id,email:row.email})),auftraege};
}
/** Zuteilen macht nur Lars. Das Auto kommt aus dem Auftrag, Leistung und Hinweis schreibt er selbst. */
export async function legePartnerauftragAn(env,order,{partner:account,leistung,hinweis=''}){
  need(partner(env).some(row=>row.id===account),'Bitte einen Partner mit dem Recht „Partneraufträge“ wählen.');
  need(typeof leistung==='string'&&leistung.trim()&&leistung.length<=120&&typeof hinweis==='string'&&hinweis.length<=600,'Bitte die Leistung eintragen (höchstens 120 Zeichen, Hinweis höchstens 600).');
  need(!/[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+|\b0)\d[\d ()/.-]{6,}\d/.test(leistung+' '+hinweis),'Bitte keine Telefonnummer oder E-Mail-Adresse des Kunden eintragen.');
  const s=order.source??{},at=jetzt(),id=randomUUID();
  await env.DB.batch([env.DB.prepare('INSERT INTO kz_partnerauftraege(id,order_id,account_id,leistung,fahrzeug,hinweis,erstellt_am,geaendert_am) VALUES(?,?,?,?,?,?,?,?)').bind(id,order.id,account,leistung.trim(),(s.vehicle||[s.vehicleMake,s.vehicleModel].filter(Boolean).join(' ')||'Fahrzeug offen').slice(0,120),hinweis.trim(),at,at),protokoll(env,'betreiber','Partnerauftrag angelegt',order.id,{},at)]);
}
export async function zieheZurueck(env,{id}){
  const result=await env.DB.prepare("UPDATE kz_partnerauftraege SET status='zurueckgezogen',version=version+1,geaendert_am=? WHERE id=? AND status!='zurueckgezogen'").bind(jetzt(),String(id)).run();
  need(result.meta.changes===1,'Dieser Partnerauftrag ist schon zurückgezogen.',409);
}
/** Weg für den angemeldeten Partner (server/team.mjs prüft die Anmeldung). @param {any} env @param {Request} request @param {any} who */
export async function handlePartner(env,request,who){
  need(who.permissions.includes(PARTNER_GRANT),'Partneraufträge sind nicht freigegeben.',403);
  if(request.method==='POST'){
    const input=await inputFor(env,request);
    need(['angenommen','fertig'].includes(input.status)&&Number.isSafeInteger(input.version)&&typeof input.rueckmeldung==='string'&&input.rueckmeldung.length<=600,'Bitte Status und Rückmeldung prüfen.');
    const result=await env.DB.prepare("UPDATE kz_partnerauftraege SET status=?,rueckmeldung=?,version=version+1,geaendert_am=? WHERE id=? AND account_id=? AND version=? AND status!='zurueckgezogen'").bind(input.status,input.rueckmeldung.trim(),jetzt(),String(input.id),who.id,input.version).run();
    need(result.meta.changes===1,'Dieser Auftrag wurde geändert. Bitte neu laden.',409);
  }else need(request.method==='GET','Methode nicht erlaubt.',405);
  const rows=(await env.DB.prepare("SELECT id,leistung,fahrzeug,hinweis,status,rueckmeldung,version FROM kz_partnerauftraege WHERE account_id=? AND status!='zurueckgezogen' ORDER BY erstellt_am DESC LIMIT 100").bind(who.id).all()).results;
  return authResponse({items:rows});
}
