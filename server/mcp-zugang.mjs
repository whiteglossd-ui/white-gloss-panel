// KI-Zugänge im Panel (nur Betreiber): sehen, welche Verbindungen bestehen, Kundendaten freigeben oder sperren, Verbindung trennen.
// Hier entsteht keine Verbindung. Das passiert nur über die Anmeldung mit Lars' Bestätigung (server/mcp-auth.mjs).
import {mcpConfig,mcpSchema} from './mcp-auth.mjs';
import {MCP_DRAFT_SCOPE,customerDataAllowed,datenkernToolsAvailable,setCustomerDataAllowed} from './mcp-rechte.mjs';

export const MCP_ZUGANG_PATH='/api/ki/zugang';
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});

/** @param {any} env */
async function overview(env){
  const config=mcpConfig(env);
  if(!config)return {eingerichtet:false,entwuerfe:datenkernToolsAvailable(env),kundendaten:false,verbindungen:[]};
  const marks=config.clients.map((_,index)=>'?'+(index+3)).join(',');
  const rows=(await env.DB.prepare(`SELECT id,client,scope,expires FROM mcp_grants g WHERE revoked=0 AND expires>?1 AND owner=?2 AND client IN (${marks}) AND EXISTS(SELECT 1 FROM mcp_tokens t WHERE t.grant_id=g.id AND t.used=0 AND t.expires>?1) ORDER BY expires DESC LIMIT 50`)
    .bind(Date.now(),config.owner,...config.clients.map(entry=>entry.id)).all()).results??[];
  const names=new Map(config.clients.map(entry=>[entry.id,entry.name]));
  // Nur eine Kurzkennung: Die volle Kennung der Verbindung bleibt auf dem Server.
  return {eingerichtet:true,adresse:config.resource,entwuerfe:datenkernToolsAvailable(env),kundendaten:await customerDataAllowed(env),
    verbindungen:rows.map(row=>({id:row.id.slice(0,12),name:names.get(row.client)??'KI-Verbindung',art:row.scope===MCP_DRAFT_SCOPE?'webseite':'panel',bis:new Date(row.expires).toISOString()}))};
}
/** @param {any} env @param {Request} request @param {boolean} isOwner */
export async function handleMcpZugang(env,request,isOwner){
  if(isOwner!==true)return reply({error:'Nur für den Betreiber.'},403);
  await mcpSchema(env);
  if(request.method==='GET')return reply(await overview(env));
  if(request.method!=='POST')return reply({error:'Nur GET oder POST erlaubt.'},405);
  if(request.headers.get('origin')!==env.PANEL_ORIGIN||!request.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Ungültiger Ursprung.'},403);
  /** @type {any} */ let input;
  try{const raw=await request.text();if(raw.length>2000)throw new Error('size');input=JSON.parse(raw);}catch{return reply({error:'Eingabe ungültig.'},400);}
  const keys=input&&typeof input==='object'&&!Array.isArray(input)?Object.keys(input):[];
  if(keys.length===1&&typeof input.kundendaten==='boolean')await setCustomerDataAllowed(env,input.kundendaten);
  else if(keys.length===1&&typeof input.trennen==='string'&&/^[A-Za-z0-9_-]{12}$/.test(input.trennen)){
    const done=await env.DB.prepare('UPDATE mcp_grants SET revoked=1 WHERE revoked=0 AND substr(id,1,12)=?').bind(input.trennen).run();
    if(done.meta.changes===0)return reply({error:'Diese Verbindung gibt es nicht mehr.'},404);
  }else return reply({error:'Eingabe ungültig.'},400);
  return reply(await overview(env));
}
