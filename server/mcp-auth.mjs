import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';

import {MCP_READ_SCOPE,MCP_DRAFT_SCOPE,supportedScopes,requestedScopes,grantScopeValid,mcpSettingsSchema} from './mcp-rechte.mjs';

export const MCP_SCOPE=MCP_READ_SCOPE;
export const mcpHash=value=>createHash('sha256').update(value).digest('hex');
const random=()=>randomBytes(32).toString('base64url');
export const mcpJson=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer',...headers}});
export class McpError extends Error {constructor(code,status=400){super(code);this.status=status;}}
const requireValue=(ok,code='invalid_request',status=400)=>{if(!ok)throw new McpError(code,status);};
const validRedirect=value=>{try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.hash?url.href:null;}catch{return null;}};
// Zwei vorregistrierte Verbindungen, nie mehr: ChatGPT (lesen oder Webseite-Entwürfe, Lars wählt bei der
// Freigabe) und optional der eigene Copilot (Open WebUI, nur panel:read). Kein DCR, keine fremden Clients.
// Kundendaten bleiben für die erste Verbindung gesperrt, bis Lars sie im Panel freigibt;
// für den Copilot bleiben sie immer gesperrt (server/mcp-rechte.mjs).
export function mcpConfig(env){
  if(env.PANEL_MCP_ENABLED!=='true')return null;
  try{
    const origin=new URL(env.PANEL_ORIGIN),redirect=validRedirect(env.PANEL_MCP_REDIRECT_URI);
    if(origin.protocol!=='https:'||origin.origin!==env.PANEL_ORIGIN||!redirect||!env.PANEL_MCP_CLIENT_ID||! /^[a-f0-9]{64}$/.test(env.OWNER_EMAIL_SHA256??'')||Buffer.from(env.CONFIG_KEY??'','base64').length!==32)return null;
    const clients=[{id:env.PANEL_MCP_CLIENT_ID,redirect,name:'ChatGPT',scopes:[MCP_READ_SCOPE,MCP_DRAFT_SCOPE]}];
    if(env.PANEL_MCP_CLIENT_ID_2||env.PANEL_MCP_REDIRECT_URI_2){
      const redirect2=validRedirect(env.PANEL_MCP_REDIRECT_URI_2),name2=typeof env.PANEL_MCP_CLIENT_NAME_2==='string'&&env.PANEL_MCP_CLIENT_NAME_2.trim()?env.PANEL_MCP_CLIENT_NAME_2.trim().slice(0,40):'Copilot';
      if(!redirect2||!env.PANEL_MCP_CLIENT_ID_2||env.PANEL_MCP_CLIENT_ID_2===env.PANEL_MCP_CLIENT_ID||redirect2===redirect)return null;
      clients.push({id:env.PANEL_MCP_CLIENT_ID_2,redirect:redirect2,name:name2,scopes:[MCP_READ_SCOPE]});
    }
    return {origin:origin.origin,resource:origin.origin+'/mcp',client:clients[0].id,redirect,clients,owner:env.OWNER_EMAIL_SHA256};
  }catch{return null;}
}
const clientFor=(config,id)=>config.clients.find(entry=>entry.id===id)??null;
export async function mcpSchema(env){
  await env.DB.batch([
    'CREATE TABLE IF NOT EXISTS mcp_codes(hash TEXT PRIMARY KEY,client TEXT NOT NULL,redirect TEXT NOT NULL,resource TEXT NOT NULL,owner TEXT NOT NULL,challenge TEXT NOT NULL,expires INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS mcp_grants(id TEXT PRIMARY KEY,owner TEXT NOT NULL,client TEXT NOT NULL,resource TEXT NOT NULL,scope TEXT NOT NULL,expires INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS mcp_tokens(hash TEXT PRIMARY KEY,grant_id TEXT NOT NULL REFERENCES mcp_grants(id),kind TEXT NOT NULL,expires INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0)',
    'CREATE INDEX IF NOT EXISTS mcp_tokens_grant ON mcp_tokens(grant_id)',
    'CREATE TABLE IF NOT EXISTS mcp_consents(hash TEXT PRIMARY KEY,expires INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS mcp_rates(bucket INTEGER NOT NULL,kind TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(bucket,kind))',
    mcpSettingsSchema
  ].map(sql=>env.DB.prepare(sql)));
  // Nachrüsten: Der erlaubte Scope steht am Einmal-Code, damit der Tausch nie mehr gibt, als Lars bestätigt hat.
  const columns=(await env.DB.prepare('PRAGMA table_info(mcp_codes)').all()).results??[];
  if(!columns.some(column=>column.name==='scope'))await env.DB.prepare(`ALTER TABLE mcp_codes ADD COLUMN scope TEXT NOT NULL DEFAULT '${MCP_READ_SCOPE}'`).run();
}
export async function mcpLimit(env,kind,max=120){
  const bucket=Math.floor(Date.now()/60000);
  await env.DB.prepare('INSERT INTO mcp_rates VALUES(?,?,1) ON CONFLICT(bucket,kind) DO UPDATE SET count=count+1').bind(bucket,kind).run();
  await env.DB.prepare('DELETE FROM mcp_rates WHERE bucket<?').bind(bucket-2).run();
  const row=await env.DB.prepare('SELECT count FROM mcp_rates WHERE bucket=? AND kind=?').bind(bucket,kind).first();
  requireValue(row.count<=max,'rate_limit_exceeded',429);
}
export async function mcpBody(request,max=16384){
  const reader=request.body?.getReader();if(!reader)return '';
  let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){void reader.cancel();throw new McpError('request_too_large',413);}chunks.push(value);}return Buffer.concat(chunks).toString('utf8');}finally{reader.releaseLock();}
}
function unique(params){for(const key of params.keys())requireValue(params.getAll(key).length===1);return Object.fromEntries(params);}
function authorizeParams(env,config,params){
  const p=unique(params),entry=clientFor(config,p.client_id);
  requireValue(entry&&p.redirect_uri===entry.redirect&&p.resource===config.resource);
  // Ohne scope-Angabe gilt der Umfang dieser Verbindung; Lars entscheidet trotzdem auf der Freigabeseite.
  const scopes=p.scope===undefined?entry.scopes.filter(scope=>supportedScopes(env).includes(scope)):requestedScopes(env,p.scope);
  requireValue(p.response_type==='code'&&scopes!==null&&scopes.length>0&&scopes.every(scope=>entry.scopes.includes(scope))&&p.code_challenge_method==='S256'&&/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge??''));
  requireValue(typeof p.state==='string'&&p.state.length>0&&p.state.length<=1024);
  return {p,entry,scopes};
}
function signed(env,value){const body=Buffer.from(JSON.stringify(value)).toString('base64url');return body+'.'+createHmac('sha256',Buffer.from(env.CONFIG_KEY,'base64')).update(body).digest('base64url');}
function verified(env,value){
  requireValue(typeof value==='string'&&value.length<=8000);const [body,signature,...rest]=value.split('.');
  requireValue(rest.length===0&&/^[A-Za-z0-9_-]{43}$/.test(signature??''));
  const expected=createHmac('sha256',Buffer.from(env.CONFIG_KEY,'base64')).update(body).digest();
  const supplied=Buffer.from(signature,'base64url');requireValue(supplied.length===expected.length&&timingSafeEqual(expected,supplied),'invalid_consent',403);
  try{return JSON.parse(Buffer.from(body,'base64url').toString());}catch{throw new McpError('invalid_consent',403);}
}
const html=(config,body,entry)=>new Response('<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>White-Gloss · KI-Verbindung</title><body><main>'+body+'</main></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'origin','Content-Security-Policy':`default-src 'none'; form-action 'self' ${new URL(entry?.redirect??config.redirect).origin}; frame-ancestors 'none'; base-uri 'none'`}});
async function ownerIdentity(env,request,resolveIdentity){
  const identity=await resolveIdentity(request);if(!identity)return null;
  requireValue(mcpHash(identity)===env.OWNER_EMAIL_SHA256,'owner_required',403);return identity;
}
function challenge(env,config){return mcpJson({error:'invalid_token'},401,{'WWW-Authenticate':`Bearer resource_metadata="${config.origin}/.well-known/oauth-protected-resource/mcp", scope="${supportedScopes(env).join(' ')}"`});}
export async function mcpAuthenticate(env,request,config){
  const raw=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization')??'')?.[1];
  if(!raw)return challenge(env,config);
  const row=await env.DB.prepare('SELECT g.*,t.expires token_expires FROM mcp_tokens t JOIN mcp_grants g ON g.id=t.grant_id WHERE t.hash=? AND t.kind=\'access\'').bind(mcpHash(raw)).first();
  if(!row||row.revoked||row.owner!==config.owner||!clientFor(config,row.client)||row.resource!==config.resource||!grantScopeValid(row.scope)||row.expires<=Date.now()||row.token_expires<=Date.now())return challenge(env,config);
  return row;
}
async function issueTokens(env,grant,claim,scope){
  const access=random(),refresh=random(),now=Date.now();
  // Claim and token creation share the same BEGIN IMMEDIATE transaction. A losing
  // concurrent exchange cannot mint usable tokens.
  const results=await env.DB.batch([
    claim,
    env.DB.prepare('INSERT INTO mcp_tokens SELECT ?,?,\'access\',?,0 WHERE changes()=1').bind(mcpHash(access),grant,now+900000),
    env.DB.prepare('INSERT INTO mcp_tokens SELECT ?,?,\'refresh\',?,0 WHERE changes()=1').bind(mcpHash(refresh),grant,now+30*86400000)
  ]);
  requireValue(results[0].meta.changes===1,'invalid_grant');
  return mcpJson({access_token:access,refresh_token:refresh,token_type:'Bearer',expires_in:900,scope});
}
/** Lars sieht vor der Freigabe genau, was die Verbindung darf. Fragt sie beides an, wählt Lars eines davon. */
const escapeHtml=value=>value.replace(/[&<>"']/g,sign=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[sign]));
function consentPage(scopes,consent,name,customerNever=false){
  const read=scopes.includes(MCP_READ_SCOPE),draft=scopes.includes(MCP_DRAFT_SCOPE),label=escapeHtml(name);
  const parts=[`<h1>White-Gloss Panel mit ${label} verbinden</h1>`];
  if(draft)parts.push(`<h2>Webseite: lesen und Entwürfe</h2><p>${label} liest Preise, Texte, Fragen, Zeiten und Orte der Webseite und legt Entwürfe an. Kundendaten sind für diese Verbindung immer gesperrt. Veröffentlichen und Löschen kannst nur du im Panel.</p>`);
  if(read)parts.push(`<h2>Panel: nur lesen</h2><p>${label} liest den Verbindungsstatus ohne Zugangsdaten und die Webseite (Preise, Texte, Zeiten, Orte). Aufträge, Kunden, Fahrzeuge, bestätigte Termine, Nachrichten und Finanzdaten bleiben für diese Verbindung ${customerNever?'immer gesperrt':'gesperrt, bis du Kundendaten im Panel freigibst'}. Keine Änderungen oder Nachrichtenversände.</p>`);
  parts.push(`<p>Nur freigeben, wenn du diese Verbindung selbst in ${label} gestartet hast.</p>`);
  const buttons=[...(draft?['<button name="decision" value="allow_draft">Webseite und Entwürfe erlauben</button>']:[]),...(read?['<button name="decision" value="allow">Lesezugriff erlauben</button>']:[]),'<button name="decision" value="deny">Ablehnen</button>'];
  return parts.join('')+'<form method="post" action="/auth/mcp/authorize"><input type="hidden" name="consent" value="'+consent+'">'+buttons.join(' ')+'</form>';
}
export async function handleMcpOAuth(env,request,config,resolveIdentity){
  const url=new URL(request.url),path=url.pathname;
  if(path.startsWith('/.well-known/')){
    if(request.method!=='GET')return mcpJson({error:'method_not_allowed'},405,{Allow:'GET'});
    if(['/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/mcp'].includes(path))return mcpJson({resource:config.resource,authorization_servers:[config.origin],scopes_supported:supportedScopes(env),bearer_methods_supported:['header']});
    if(path==='/.well-known/oauth-authorization-server')return mcpJson({issuer:config.origin,authorization_endpoint:config.origin+'/auth/mcp/authorize',token_endpoint:config.origin+'/auth/mcp/token',revocation_endpoint:config.origin+'/auth/mcp/revoke',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none'],revocation_endpoint_auth_methods_supported:['none'],scopes_supported:supportedScopes(env),authorization_response_iss_parameter_supported:true});
    return mcpJson({error:'not_found'},404);
  }
  if(path==='/auth/mcp/authorize'&&request.method==='GET'){
    const {p:params,entry,scopes}=authorizeParams(env,config,url.searchParams),identity=await ownerIdentity(env,request,resolveIdentity);
    if(!identity)return html(config,'<h1>Betreiberanmeldung erforderlich</h1><p><a href="/auth/login" target="_blank" rel="noopener noreferrer">Im Panel anmelden</a>. Anschließend diesen Tab neu laden. Kundenkonten können keine KI-Verbindung freigeben.</p>',entry);
    await mcpLimit(env,'consent:'+config.owner,60);
    const consent=signed(env,{params,session:mcpHash(request.headers.get('cookie')??''),expires:Date.now()+300000,nonce:random()});
    return html(config,consentPage(scopes,consent,entry.name,entry!==config.clients[0]),entry);
  }
  if(!['/auth/mcp/authorize','/auth/mcp/token','/auth/mcp/revoke'].includes(path))return mcpJson({error:'not_found'},404);
  if(request.method!=='POST')return mcpJson({error:'method_not_allowed'},405,{Allow:'POST'});
  requireValue(/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type')??''),'unsupported_media_type',415);
  const p=unique(new URLSearchParams(await mcpBody(request)));
  if(path==='/auth/mcp/authorize'){
    requireValue(request.headers.get('origin')===config.origin,'invalid_origin',403);
    requireValue(await ownerIdentity(env,request,resolveIdentity),'owner_required',403);
    const saved=verified(env,p.consent);requireValue(saved.expires>Date.now()&&saved.session===mcpHash(request.headers.get('cookie')??''),'invalid_consent',403);
    const {p:params,entry,scopes}=authorizeParams(env,config,new URLSearchParams(saved.params));
    const granted=p.decision==='allow'?MCP_READ_SCOPE:p.decision==='allow_draft'?MCP_DRAFT_SCOPE:null;
    requireValue(p.decision==='deny'||granted!==null&&scopes.includes(granted));
    const used=await env.DB.prepare('INSERT OR IGNORE INTO mcp_consents VALUES(?,?)').bind(mcpHash(p.consent),saved.expires).run();requireValue(used.meta.changes===1,'invalid_consent',403);
    const target=new URL(entry.redirect);target.searchParams.set('state',params.state);target.searchParams.set('iss',config.origin);
    if(p.decision==='deny')target.searchParams.set('error','access_denied');
    else{const code=random();await env.DB.prepare('INSERT INTO mcp_codes(hash,client,redirect,resource,owner,challenge,expires,scope) VALUES(?,?,?,?,?,?,?,?)').bind(mcpHash(code),entry.id,entry.redirect,config.resource,config.owner,params.code_challenge,Date.now()+60000,granted).run();target.searchParams.set('code',code);}
    return new Response(null,{status:303,headers:{Location:target.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  }
  const entry=clientFor(config,p.client_id);requireValue(entry,'invalid_client');
  if(path==='/auth/mcp/revoke'){
    requireValue(typeof p.token==='string'&&p.token.length<=512);
    await env.DB.prepare('UPDATE mcp_grants SET revoked=1 WHERE client=? AND id IN (SELECT grant_id FROM mcp_tokens WHERE hash=?)').bind(entry.id,mcpHash(p.token)).run();return mcpJson({});
  }
  // resource darf am Token-Endpunkt fehlen (manche Clients lassen es weg); wenn angegeben, muss es exakt stimmen.
  requireValue(p.resource===undefined||p.resource===config.resource,'invalid_target');requireValue(!p.scope||requestedScopes(env,p.scope)!==null,'invalid_scope');
  if(p.grant_type==='authorization_code'){
    requireValue(typeof p.code==='string'&&p.redirect_uri===entry.redirect&&/^[A-Za-z0-9._~-]{43,128}$/.test(p.code_verifier??''),'invalid_grant');
    const row=await env.DB.prepare('SELECT * FROM mcp_codes WHERE hash=?').bind(mcpHash(p.code)).first();
    requireValue(row&&grantScopeValid(row.scope)&&!row.used&&row.expires>Date.now()&&row.owner===config.owner&&row.client===entry.id&&row.redirect===entry.redirect&&row.resource===config.resource&&row.challenge===createHash('sha256').update(p.code_verifier).digest('base64url'),'invalid_grant');
    await mcpLimit(env,'exchange:'+config.owner,60);
    const grant=random();
    // Create the empty grant before the guarded exchange; concurrent losers have no tokens.
    await env.DB.prepare('INSERT INTO mcp_grants VALUES(?,?,?,?,?,?,0)').bind(grant,config.owner,entry.id,config.resource,row.scope,Date.now()+30*86400000).run();
    return issueTokens(env,grant,env.DB.prepare('UPDATE mcp_codes SET used=1 WHERE hash=? AND used=0 AND expires>?').bind(row.hash,Date.now()),row.scope);
  }
  if(p.grant_type==='refresh_token'){
    requireValue(typeof p.refresh_token==='string'&&p.refresh_token.length<=512,'invalid_grant');
    const row=await env.DB.prepare('SELECT t.*,g.revoked,g.owner,g.client,g.resource,g.scope,g.expires grant_expires FROM mcp_tokens t JOIN mcp_grants g ON g.id=t.grant_id WHERE t.hash=? AND t.kind=\'refresh\'').bind(mcpHash(p.refresh_token)).first();
    requireValue(row&&row.owner===config.owner&&row.client===entry.id&&row.resource===config.resource&&grantScopeValid(row.scope),'invalid_grant');
    if(row.used){await env.DB.prepare('UPDATE mcp_grants SET revoked=1 WHERE id=?').bind(row.grant_id).run();throw new McpError('invalid_grant');}
    requireValue(!p.scope||p.scope.split(' ').includes(row.scope),'invalid_scope');
    requireValue(!row.revoked&&row.expires>Date.now()&&row.grant_expires>Date.now(),'invalid_grant');
    await mcpLimit(env,'refresh:'+row.grant_id,60);
    try{return await issueTokens(env,row.grant_id,env.DB.prepare('UPDATE mcp_tokens SET used=1 WHERE hash=? AND used=0 AND expires>? AND EXISTS(SELECT 1 FROM mcp_grants WHERE id=? AND revoked=0 AND expires>?)').bind(row.hash,Date.now(),row.grant_id,Date.now()),row.scope);}
    catch(error){if(error instanceof McpError)await env.DB.prepare('UPDATE mcp_grants SET revoked=1 WHERE id=?').bind(row.grant_id).run();throw error;}
  }
  throw new McpError('unsupported_grant_type');
}
export async function mcpMaintenance(env,now=Date.now()){
  await env.DB.batch([
    env.DB.prepare('DELETE FROM mcp_codes WHERE expires<?').bind(now),
    env.DB.prepare('DELETE FROM mcp_consents WHERE expires<?').bind(now),
    env.DB.prepare('DELETE FROM mcp_tokens WHERE grant_id IN (SELECT id FROM mcp_grants WHERE expires<?)').bind(now),
    env.DB.prepare('DELETE FROM mcp_grants WHERE expires<?').bind(now),
    env.DB.prepare('DELETE FROM mcp_rates WHERE bucket<?').bind(Math.floor(now/60000)-2)
  ]);
}

