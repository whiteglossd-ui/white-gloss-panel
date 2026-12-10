import {proactiveSkills,automationConfig} from './proactive.mjs';
import {normalizePortalOptions} from '../../portal-options.mjs';
import {bookingSkills} from './booking.mjs';
import {need} from '../../../src/domain.mjs';
import {sales} from './sales_leads.mjs';
import {operations} from './operations_calendar.mjs';
import {communications} from './communications.mjs';
import {finance} from './finance_accounting.mjs';
import {cloud} from './cloud_documents.mjs';
import {validateSchema} from '../../ai/tool-registry.mjs';
import {stageMiraApproval} from '../../ai/approvals.mjs';
export const skills=new Map([...sales,...operations,...communications,...finance,...cloud,...bookingSkills,...proactiveSkills].map(s=>[s.name,s]));
export const groups=[...new Set([...skills.values()].map(s=>s.skillGroup))];
export async function preferences(env,synthetic){
  const key=synthetic?'miraSkillsTest':'miraSkills';
  const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  const saved=JSON.parse(row?.value??'{}');
  return {automation:automationConfig(saved.automation),draftSince:saved.draftSince??Date.now(),options:saved.options??[],enabled:Object.fromEntries(groups.map(g=>[g,saved.enabled?.[g]!==false])),tone:saved.tone??'sachlich',salutation:saved.salutation??'Sie',profile:saved.profile??'automotive'};
}
export async function savePreferences(env,synthetic,input){
  need(input.enabled&&groups.every(g=>typeof input.enabled[g]==='boolean')&&Object.keys(input.enabled).length===groups.length,'Skill-Auswahl unvollständig.');
  need(['freundlich','sachlich','knapp'].includes(input.tone)&&['Du','Sie'].includes(input.salutation)&&['automotive','trades','services'].includes(input.profile),'Stil oder Branchenprofil ungültig.');
  const previous=await preferences(env,synthetic);
  const automation=automationConfig(input.automation??previous.automation);
  const value={automation,draftSince:previous.automation.autoDraft&&automation.autoDraft?previous.draftSince:Date.now(),options:normalizePortalOptions(input.options??previous.options),enabled:input.enabled,tone:input.tone,salutation:input.salutation,profile:input.profile};
  await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(synthetic?'miraSkillsTest':'miraSkills',JSON.stringify(value)).run();
  return value;
}
export async function runSteps(env,synthetic,session,steps){
  need(Array.isArray(steps)&&steps.length&&steps.length<=4,'Eine bis vier Werkzeugrunden auswählen.');
  const config=await preferences(env,synthetic);
  const selected=steps.map(({name,input},index)=>{
    const skill=skills.get(name);
    need(skill&&config.enabled[skill.skillGroup],'Skill nicht verfügbar.',403);
    need(skill.mode==='read'||index===steps.length-1,'Eine Freigabe schließt den Ablauf ab.');
    return {skill,input:validateSchema(skill.parameters,input)};
  });
  const results=[];
  for(const {skill,input} of selected){
    const execute=()=>skill.execute(env,input,synthetic);
    if(skill.mode==='read'){
      const log=outcome=>env.DB.prepare('INSERT INTO mira_read_log(skill,skill_group,synthetic,created_at,outcome) VALUES(?,?,?,?,?)').bind(skill.name,skill.skillGroup,Number(synthetic),new Date().toISOString(),outcome).run();
      let value;
      try{value=await execute();}catch(error){await log('Abfrage fehlgeschlagen');throw error;}
      await log('Abfrage abgeschlossen');results.push({name:skill.name,value});continue;
    }
    const value=await execute();
    need(value?.tool&&value.input,'Aktionsvorschau fehlt.');
    const approval=await stageMiraApproval(env,session,synthetic,value.tool,value.input,{name:skill.name,group:skill.skillGroup,summary:skill.previewSummary(value)});
    return {results,approval:{...approval,state:'pending_approval',skill:skill.name,arguments:input,parameters:skill.parameters,tool:value.tool,details:value.details??[]},summary:value.summary};
  }
  return {results};
}
