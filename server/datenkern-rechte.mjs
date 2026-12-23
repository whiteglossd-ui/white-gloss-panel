// Datenkern Etappe 2C: Rechte. Die Rolle kommt ausschließlich aus der serverseitigen Anmeldung, nie aus der Eingabe.
// Anmeldungen entstehen nur über die Fabriken unten (gekennzeichnet). Ein nachgebautes Objekt zählt als „nicht angemeldet“.
// KI: lesen, Texte prüfen, eigene Entwürfe anlegen und ändern. Mitarbeiter: nur lesen (B-6, Lars 22.12.2026). Alles andere (Veröffentlichen, Rückgängig,
// Papierkorb, Wiederherstellen, Zurücksetzen, Reihenfolge, Protokoll, Bild-Upload) nur der Betreiber.
// Die Datenkern-Engine prüft dasselbe ein zweites Mal (Trigger und ownerOnly), diese Schicht ersetzt das nicht.

/**
 * Mitarbeiterrecht für „Webseite & Preise“: nur ansehen (B-6). Hieß bis 23.12.2026 datenkern.entwurf und versprach damit mehr,
 * als es darf. Alte Zugänge behalten ihr Leserecht: Der alte Name zählt beim Lesen wie der neue, nie als Schreibrecht.
 */
export const DATENKERN_STAFF_GRANT='datenkern.ansehen';
export const DATENKERN_STAFF_GRANT_ALT='datenkern.entwurf';
/** Eigener Scope für KI-Entwürfe über MCP. Verbindungen mit „panel:read“ schreiben nichts. */
export const DATENKERN_MCP_SCOPE='panel:datenkern.entwurf';
/** Werkstattrecht wie in server/workshop.mjs (hier nicht importiert, damit keine Fachmodule mitgeladen werden; Test prüft Gleichheit). */
export const WORKSHOP_GRANT='workshop.operate';

/** Wer was darf. lesen und entwurf: alle angemeldeten Rollen. Rest: nur Betreiber. */
export const DATENKERN_ACTIONS=Object.freeze({
  lesen:Object.freeze(['betreiber','mitarbeiter','ki']),
  // B-6 (Antigravity, Lars 22.12.2026): Editor strikt nur Lars. Mitarbeiter sehen nur; die Engine prüft es ein zweites Mal.
  entwurf:Object.freeze(['betreiber','ki']),
  freigaben:Object.freeze(['betreiber']),
  protokoll:Object.freeze(['betreiber']),
  papierkorb:Object.freeze(['betreiber']),
  wiederherstellen:Object.freeze(['betreiber']),
  zuruecksetzen:Object.freeze(['betreiber']),
  reihenfolge:Object.freeze(['betreiber']),
  veroeffentlichen:Object.freeze(['betreiber']),
  rueckgaengig:Object.freeze(['betreiber']),
  bild_hochladen:Object.freeze(['betreiber'])
});
/** @typedef {keyof typeof DATENKERN_ACTIONS} DatenkernAction */

const issued=new WeakSet();
/** @template T @param {T} value @returns {Readonly<T>} */
function issue(value){const frozen=Object.freeze(value);issued.add(frozen);return frozen;}
const SAFE_ID=/^[A-Za-z0-9_-]{1,64}$/;

/** Betreiber-Sitzung (nach sessionIdentity + OWNER_EMAIL_SHA256 im Server). Keine E-Mail im Datenkern. */
export const ownerAuth=()=>issue({via:'owner_session'});
/**
 * Mitarbeiter-Sitzung aus server/team.mjs (account: id, enabled, permissions). E-Mail wird nicht übernommen.
 * @param {{id?:unknown,enabled?:unknown,permissions?:unknown}} account
 */
export const teamAuth=account=>issue({via:'team_session',id:account?.id,enabled:account?.enabled===true,permissions:Array.isArray(account?.permissions)?[...account.permissions]:[]});
/**
 * KI über MCP: geprüfte Zeile aus mcp_grants (mcpAuthenticate). Owner und Client werden nicht übernommen.
 * @param {{id?:unknown,scope?:unknown,revoked?:unknown}} grant
 */
export const mcpAuth=grant=>issue({via:'mcp',id:grant?.id,scope:typeof grant?.scope==='string'?grant.scope:'',revoked:Boolean(grant?.revoked)});
/** KI-Assistent im Panel (serverseitig gestartet, nicht über das Netz erreichbar). */
export const kiAssistantAuth=()=>issue({via:'ki_assistent'});

/** Echte Anmeldung (aus einer Fabrik oben), egal ob mit Datenkern-Recht. @param {unknown} auth */
export const isIssuedAuth=auth=>typeof auth==='object'&&auth!==null&&issued.has(auth);

/**
 * Rolle für den Datenkern aus einer Anmeldung. null = kein Zugriff (nicht angemeldet, Kunde, Werkstatt, ohne Recht).
 * @param {any} auth
 * @returns {{actor:string,actorKind:'betreiber'|'mitarbeiter'|'ki',via:string,canDraft:boolean}|null}
 */
export function datenkernActor(auth){
  if(!isIssuedAuth(auth))return null;
  switch(auth.via){
    case 'owner_session':return {actor:'betreiber',actorKind:'betreiber',via:auth.via,canDraft:true};
    case 'team_session':{
      if(!auth.enabled||typeof auth.id!=='string'||!SAFE_ID.test(auth.id))return null;
      if(![DATENKERN_STAFF_GRANT,DATENKERN_STAFF_GRANT_ALT].some(grant=>auth.permissions.includes(grant))||auth.permissions.includes(WORKSHOP_GRANT))return null;
      return {actor:'mitarbeiter:'+auth.id,actorKind:'mitarbeiter',via:auth.via,canDraft:false};
    }
    case 'mcp':{
      if(auth.revoked||typeof auth.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(auth.id))return null;
      // Nur eine Kurzkennung der Verbindung ins unveränderliche Protokoll, nicht die ganze interne Kennung.
      return {actor:'ki:mcp:'+auth.id.slice(0,8),actorKind:'ki',via:auth.via,canDraft:auth.scope.split(' ').includes(DATENKERN_MCP_SCOPE)};
    }
    case 'ki_assistent':return {actor:'ki:assistent',actorKind:'ki',via:auth.via,canDraft:true};
    default:return null;
  }
}

/**
 * Darf diese Rolle die Aktion? Entwürfe zusätzlich nur mit Entwurfsrecht (KI-Scope).
 * @param {ReturnType<typeof datenkernActor>} who @param {DatenkernAction} action
 */
export function datenkernAllowed(who,action){
  if(!who||!Object.hasOwn(DATENKERN_ACTIONS,action))return false;
  if(!DATENKERN_ACTIONS[action].includes(who.actorKind))return false;
  return action!=='entwurf'||who.canDraft;
}

/** Meldung, wenn eine Aktion verweigert wird (ohne Interna). @param {ReturnType<typeof datenkernActor>} who @param {string} action */
export function deniedMessage(who,action){
  if(!who)return 'Kein Zugriff auf den Datenkern.';
  if(action==='entwurf'&&who.actorKind==='mitarbeiter')return 'Inhalte der Webseite ändert nur Lars (Betreiber). Mitarbeiter sehen sie nur.';
  if(action==='entwurf'&&!who.canDraft)return 'Diese Verbindung darf nur lesen. Entwürfe braucht eine eigene Freigabe von Lars.';
  return 'Das darf nur der Betreiber (Lars). KI und Mitarbeiter legen nur Entwürfe an.';
}
