import {need} from '../../../src/domain.mjs';
export function toolGroup(tool){
  if(/^(mail\.|portal\.|whatsapp\.|customer\.notice)/.test(tool))return 'communications';
  if(/^(invoice\.|supplier\.|receipt\.|finance\.|advisor\.)/.test(tool))return 'finance_accounting';
  if(/^(cloud\.|authority\.)/.test(tool))return 'cloud_documents';
  if(/^(order\.lead|order\.offer|order\.record\.create|customer\.record)/.test(tool))return 'sales_leads';
  return 'operations_calendar';
}
export async function assertEnabled(env,synthetic,group){
  const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(synthetic?'miraSkillsTest':'miraSkills').first();
  need(JSON.parse(row?.value??'{}').enabled?.[group]!==false,'Dieser Mira-Skill ist deaktiviert.',403);
}
