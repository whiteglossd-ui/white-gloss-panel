import {ensureWebsiteCatalog} from '../src/website-catalog.mjs';
import {industryTerms} from '../src/company.mjs';

export async function customerBrand(env){
  await ensureWebsiteCatalog(env);
  const row=await env.DB.prepare('SELECT published FROM website_settings WHERE id=1').first();
  const b=JSON.parse(row.published);
  const profile=await env.DB.prepare("SELECT json_extract(value,'$.profile') AS profile FROM settings WHERE key='miraSkills'").first();
  function link(path){
    if(!path)return '';
    try{const u=new URL(path,b.website);return u.protocol==='https:'?u.href:'';}catch{return '';}
  }
  return {name:b.name,owner:b.owner,street:b.street,city:b.city,phone:b.phone,email:b.email,
    whatsapp:link(b.whatsapp)?new URL(link(b.whatsapp)).searchParams.get('phone')??'':'',
    logo:link(b.logo),privacy:link(b.privacyPath),imprint:link(b.imprintPath),color:b.brandColor||'',terms:industryTerms(profile?.profile)};
}
