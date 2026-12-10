import {need} from '../src/domain.mjs';
import {customerBrand} from './customer-brand.mjs';

export function normalizePortalOptions(rows){
  need(Array.isArray(rows)&&rows.length<=50,'Höchstens 50 Optionen verwenden.');
  const ids=new Set();
  return rows.map(({id,title,amountCents,minutes,service})=>{
    need(typeof id==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(id)&&!ids.has(id),'Eindeutige Optionsnummer erforderlich.');
    need(typeof title==='string'&&title.trim()&&title.length<=150,'Bezeichnung erforderlich.');
    need(Number.isSafeInteger(amountCents)&&amountCents>=0&&amountCents<=10000000&&Number.isInteger(minutes)&&minutes>=0&&minutes<=1440,'Preis oder Richtdauer ungültig.');
    need(typeof service==='string'&&service.length<=100,'Leistungskennung ungültig.');
    ids.add(id);return {id,title:title.trim(),amountCents,minutes,service};
  });
}
export async function offerPresentation(env,order){
  const key=order.synthetic?'miraSkillsTest':'miraSkills';
  const config=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  const options=JSON.parse(config?.value??'{}').options??[];
  const tax=await env.DB.prepare('SELECT vat_regime FROM accounting_profile WHERE id=1').first();
  return {business:await customerBrand(env),options:options.filter(o=>(!o.service||o.service===(order.source.bookingServiceId??order.source.packageId))&&!order.offer?.lines?.some(l=>l.id==='option-'+o.id)),vatBasisPoints:order.offer?.vatBasisPoints??(tax?.vat_regime==='REGULAR'?1900:0)};
}
