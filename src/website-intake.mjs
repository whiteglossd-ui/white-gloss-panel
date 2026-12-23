import {normalizeSource,text} from './domain.mjs';

export function isWebsiteArtifact(row){
  const paths=typeof row==='string'?[row]:[row?.filename,row?.fileName,row?.sourceFile,row?.path];
  return paths.some(value=>typeof value==='string'&&(/backup|triggerdb/i.test(value)||!row?.id&&!row?.booking_id));
}
// The inbox keeps only the established business fields, never the raw Hub payload.
export function inspectWebsiteSource(row){
  const id=text(row&&typeof row==='object'?(row.id??row.booking_id):'',150);
  let source=null;
  const errors=[];
  try{source=normalizeSource(row);}catch(error){errors.push(text(error?.message,300)||'Website-Anfrage ist nicht lesbar.');}
  if(!/^[1-9]\d*$/.test(id)||!Number.isSafeInteger(Number(id)))errors.push('Website-ID fehlt oder ist nicht eindeutig numerisch.');
  if(source){
    if(!source.name)errors.push('Kundenname fehlt.');
    // Vehicle details are optional on the public form and can be completed during assessment.
    if(!source.package)errors.push('Leistung / Paket fehlt.');
    if(!source.phone&&!source.email)errors.push('Telefonnummer oder E-Mail-Adresse fehlt.');
    if(source.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(source.email))errors.push('E-Mail-Adresse ist ungültig.');
    if(!Array.isArray(source.extras)||source.extras.length>30||source.extras.some(value=>typeof value!=='string'||value.length>180))errors.push('Zusatzleistungen sind strukturell ungültig.');
  }
  const unique=[...new Set(errors)];
  return {id,source,valid:unique.length===0,errors:unique};
}

// Bausteine heißen in der Anfrage so wie in der veröffentlichten Fassung. Das betrifft auch Bausteine, die erst im Panel angelegt wurden.
// names = {kennung:{label,offen}} aus der Freigabe (server/fassung-preise.mjs). Ohne Freigabe bleiben die eingebauten Namen.
export function applyBausteinNames(entry,names){
  const source=entry.source,raw=source?.raw;
  if(!names||source?.requestKind!=='konfigurator'||raw?.package_id!=='bausteine'||!Array.isArray(raw.extra_ids)||raw.extra_ids.length!==source.extras.length)return entry;
  const known=id=>typeof id==='string'&&Object.hasOwn(names,id)?names[id]:null;
  const extras=raw.extra_ids.map((id,index)=>known(id)?.label??source.extras[index]);
  const offen=extras.filter((name,index)=>known(raw.extra_ids[index])?.offen??(source.offeneExtras??[]).includes(source.extras[index]));
  const {offeneExtras:_old,...rest}=source;
  return {...entry,source:{...rest,extras,...(offen.length?{offeneExtras:offen}:{})}};
}

export function websiteInboxSnapshot(source){
  if(!source)return {};
  const {raw:_raw,...safe}=source;
  return safe;
}

export const isMailJob=kind=>['offer','reminder','review','invoice-mail','website-receipt','inquiry-owner'].includes(kind)||/^(offer|document|protocol|invoice-reminder|invoice-copy|reminder|portal-invite)-/.test(kind);
