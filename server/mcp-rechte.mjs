// Was eine KI-Verbindung über /mcp darf. Die Rechte hängen an der Verbindung und an Lars' Freigabe, nie am Text der Anfrage.
// Zwei Arten von Verbindung, nie gemischt:
//   panel:read               Panel lesen. Kundendaten nur für die erste Verbindung und nur, wenn Lars sie im Panel freigegeben hat.
//                            Die zweite Verbindung (Copilot/Open WebUI) bekommt Kundendaten nie, auch nicht bei globaler Freigabe.
//   panel:datenkern.entwurf  Webseite lesen und Entwürfe anlegen. Kundendaten nie, auch nicht mit Freigabe.
// Veröffentlichen, Löschen, Papierkorb, Wiederherstellen und Bild-Upload gibt es über /mcp nicht: kein Werkzeug, kein Weg.
import {datenkernEnabled} from './datenkern-schalter.mjs';
import {MCP_TOOLS} from './mcp-tools.mjs';

export const MCP_READ_SCOPE='panel:read';
/** Gleicher Name wie DATENKERN_MCP_SCOPE in server/datenkern-rechte.mjs (Test prüft Gleichheit), hier ohne Datenkern-Import. */
export const MCP_DRAFT_SCOPE='panel:datenkern.entwurf';
/** Werkzeuge ohne Kundendaten. Alles andere aus MCP_TOOLS braucht die Freigabe. */
const NEUTRAL=Object.freeze(['panel_profile','panel_connections']);
/** Von Lars einzeln übergebene, ablaufende Referenzen ohne Kontaktdaten. Nur für Lese-Verbindungen. */
const HANDOFF=Object.freeze(['panel_dot_order_handoff','panel_dot_handoff_pilot']);
const HANDOFF_QUERY=/^dot-(?:pilot|order|order-check):[a-f0-9]{32}$/u;
export const CUSTOMER_DATA_BLOCKED='Kundendaten sind für diese KI-Verbindung gesperrt. Nur Lars kann sie im Panel freigeben.';

/** Datenkern-Werkzeuge gibt es nur bei eingeschaltetem und gestartetem Bereich „Webseite & Preise“. @param {any} env */
export const datenkernToolsAvailable=env=>datenkernEnabled(env)&&env?.datenkernStatus?.state==='an';
/** Scopes, die eine Verbindung anfragen darf. @param {any} env */
export const supportedScopes=env=>datenkernToolsAvailable(env)?[MCP_READ_SCOPE,MCP_DRAFT_SCOPE]:[MCP_READ_SCOPE];

/**
 * Angefragte Scopes streng lesen: nur bekannte, jeder einmal. null = ungültig.
 * @param {any} env @param {unknown} value @returns {string[]|null}
 */
export function requestedScopes(env,value){
  if(typeof value!=='string')return null;
  const list=value.split(' '),known=supportedScopes(env);
  if(list.length===0||new Set(list).size!==list.length||list.some(scope=>!known.includes(scope)))return null;
  return known.filter(scope=>list.includes(scope));
}
/** Eine gespeicherte Verbindung hat genau einen Scope. @param {unknown} scope */
export const grantScopeValid=scope=>scope===MCP_READ_SCOPE||scope===MCP_DRAFT_SCOPE;

export const mcpSettingsSchema='CREATE TABLE IF NOT EXISTS mcp_settings(id INTEGER PRIMARY KEY CHECK(id=1),customer_data INTEGER NOT NULL DEFAULT 0 CHECK(customer_data IN (0,1)),updated_at TEXT NOT NULL)';
/** Freigabe für Kundendaten. Fehlt die Zeile, ist gesperrt. @param {any} env */
export async function customerDataAllowed(env,grant=null){
  // Die globale Freigabe gilt nur für die erste Verbindung. Der Copilot (zweite Verbindung)
  // läuft über fremde Modelle und darf Kundendaten nie sehen oder ausführen.
  if(grant&&env.PANEL_MCP_CLIENT_ID_2&&grant.client===env.PANEL_MCP_CLIENT_ID_2)return false;
  const row=await env.DB.prepare('SELECT customer_data FROM mcp_settings WHERE id=1').first();
  return row?.customer_data===1;
}
/** @param {any} env @param {boolean} allowed */
export async function setCustomerDataAllowed(env,allowed){
  await env.DB.prepare('INSERT INTO mcp_settings(id,customer_data,updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET customer_data=excluded.customer_data,updated_at=excluded.updated_at')
    .bind(allowed===true?1:0,new Date().toISOString()).run();
}

/** Darf diese Verbindung das Panel-Werkzeug mit diesen Angaben aufrufen? @param {any} env @param {any} grant @param {string} name @param {any} args */
export async function panelToolAllowed(env,grant,name,args){
  if(NEUTRAL.includes(name))return true;
  if(grant?.scope!==MCP_READ_SCOPE)return false;
  if(HANDOFF.includes(name))return true;
  // Bestehende ChatGPT-Verbindungen lösen die Übergabe-Referenz über panel_orders ein. Nur genau diese Form, keine Suche.
  if(name==='panel_orders'&&Object.keys(args??{}).length===1&&typeof args.q==='string'&&HANDOFF_QUERY.test(args.q))return true;
  return customerDataAllowed(env,grant);
}

/** Datenkern-Werkzeuge für diese Verbindung (leer, wenn der Bereich aus ist). @param {any} env @param {any} grant */
async function datenkernTools(env,grant){
  if(!datenkernToolsAvailable(env))return [];
  const {DATENKERN_MCP_TOOLS}=await import('./datenkern-mcp.mjs');
  const drafts=grant?.scope===MCP_DRAFT_SCOPE;
  return DATENKERN_MCP_TOOLS.filter(tool=>drafts||tool.annotations.readOnlyHint)
    .map(tool=>({...tool,securitySchemes:[{type:'oauth2',scopes:[grant.scope]}]}));
}
/** Nur Werkzeuge, die diese Verbindung auch wirklich benutzen darf. @param {any} env @param {any} grant */
export async function toolsFor(env,grant){
  const customers=grant?.scope===MCP_READ_SCOPE&&await customerDataAllowed(env,grant);
  const panel=MCP_TOOLS.filter(tool=>customers||NEUTRAL.includes(tool.name)||grant?.scope===MCP_READ_SCOPE&&HANDOFF.includes(tool.name))
    .map(tool=>grant?.scope===MCP_READ_SCOPE?tool:{...tool,securitySchemes:[{type:'oauth2',scopes:[grant.scope]}]});
  return [...panel,...await datenkernTools(env,grant)];
}
/** Führt ein Datenkern-Werkzeug aus. null = kein Datenkern-Werkzeug dieser Verbindung. @param {any} env @param {any} grant @param {unknown} name @param {unknown} args */
export async function callDatenkern(env,grant,name,args){
  if(typeof name!=='string'||!name.startsWith('datenkern_')||!datenkernToolsAvailable(env))return null;
  const [{DATENKERN_MCP_TOOLS,callDatenkernTool},{mcpAuth}]=await Promise.all([import('./datenkern-mcp.mjs'),import('./datenkern-rechte.mjs')]);
  if(!DATENKERN_MCP_TOOLS.some(tool=>tool.name===name))return null;
  return callDatenkernTool(env.DB,mcpAuth(grant),name,args);
}
