// Datenkern: KI-Werkzeuge (MCP-Format wie server/mcp-tools.mjs), seit 23.12.2026 über server/mcp-rechte.mjs in /mcp eingebunden.
// Nur: Arbeitsstand lesen, Einträge lesen, Texte prüfen, Entwürfe anlegen und eigene Entwürfe ändern.
// Kein Veröffentlichen, Rückgängig, Papierkorb, Zurücksetzen, Reihenfolge, Protokoll oder Bild-Upload.
// Ausgaben ohne Bearbeiter-Kennungen und ohne Kundendaten. Schreiben nur mit eigenem Scope (DATENKERN_MCP_SCOPE).
import {DATENKERN_TABLES,createEntry,updateEntry,loadDraftRelease,loadLiveRelease} from '../src/datenkern.mjs';
import {gepflegteAngaben,textProblems} from '../src/datenkern-inhalte.mjs';
import {zeileLesbar} from '../src/preismarken.mjs';
import {DATENKERN_MCP_SCOPE,datenkernActor,datenkernAllowed,deniedMessage} from './datenkern-rechte.mjs';

// dk_bausteine wirkt seit 24.12.2026 nicht mehr (Pakete sind zurück) und taucht deshalb hier nicht auf.
const TABLES=Object.keys(DATENKERN_TABLES).filter(table=>table!=='dk_bausteine');
// Bilder entstehen nur über den Upload des Betreibers (Metadaten entfernen ist Pflicht), nie als KI-Eintrag.
// Ändern ebenso nur Lars (Korrektur 7, QA Muse): KI bekommt dk_media weder zum Anlegen noch zum Ändern angeboten.
// Dasselbe gilt für Bausteine, Express, Partner, Empfehlungen und Fahrzeuge. Preise und Einstellungen lehnt die Engine mit Begründung ab.
const DRAFT_TABLES=TABLES.filter(table=>!['dk_media','dk_bausteine','dk_express','dk_partner','dk_empfehlungen','dk_fahrzeuge'].includes(table));
const RESULT_MAX=60000;
const TEXT_MAX=20000;

/** [Name, Beschreibung, Eigenschaften, Pflichtfelder, schreibt?] @type {[string,string,Record<string,any>,string[],boolean][]} */
const SPECS=[
  ['datenkern_vorschau','Liest den Arbeitsstand des Datenkerns (Preise, Abholung, Inhalte) als Vorschau. Wirkt nie live; solange das V10-Gate zu ist, gelten live die bisherigen Preise.',
    {stand:{type:'string',enum:['vorschau','freigabe'],description:'vorschau = aktiv und Entwurf, freigabe = nur aktiv'}},[],false],
  ['datenkern_eintraege','Liest die Einträge einer Datenkern-Tabelle (ohne Papierkorb, ohne Bearbeiter-Kennungen). Mit kennung nur diesen einen Eintrag, mit suche nur Einträge mit diesem Text in Kennung oder Bezeichnung (für die lange Tabelle dk_fahrzeuge).',
    {tabelle:{type:'string',enum:TABLES},kennung:{type:'string',maxLength:80},suche:{type:'string',maxLength:60}},['tabelle'],false],
  ['datenkern_text_pruefen','Faktenwächter: prüft einen öffentlichen Text (keine Preise im Text, keine Garantien, keine Wochenendtermine, Slogan exakt).',
    {text:{type:'string',maxLength:TEXT_MAX}},['text'],false],
  ['datenkern_entwurf_anlegen','Legt einen neuen Eintrag als Entwurf an. Freigeben und Veröffentlichen macht nur Lars im Panel.',
    {tabelle:{type:'string',enum:DRAFT_TABLES},werte:{type:'object',description:'Felder der Tabelle inkl. id. Status bleibt Entwurf.'}},['tabelle','werte'],true],
  ['datenkern_entwurf_aendern','Ändert einen eigenen Entwurf (aktuelle Version nötig). Aktive Einträge und Status ändert nur Lars.',
    {tabelle:{type:'string',enum:DRAFT_TABLES},kennung:{type:'string',maxLength:80},version:{type:'integer',minimum:1},aenderungen:{type:'object'}},['tabelle','kennung','version','aenderungen'],true]
];

export const DATENKERN_MCP_TOOLS=Object.freeze(SPECS.map(([name,description,properties,required,writes])=>Object.freeze({
  name,description,
  inputSchema:{type:'object',properties,additionalProperties:false,...(required.length?{required}:{})},
  annotations:{readOnlyHint:!writes,destructiveHint:false,idempotentHint:!writes,openWorldHint:false},
  securitySchemes:[{type:'oauth2',scopes:[writes?DATENKERN_MCP_SCOPE:'panel:read']}]
})));

function fail(message,status=400){throw Object.assign(new Error(message),{status});}
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

/** Prüft Argumente streng nach inputSchema (keine Zusatzfelder, Typen, Listen, Pflichtfelder). */
function checkArguments(tool,args){
  if(!isObject(args))fail('Argumente müssen ein Objekt sein.');
  const {properties,required=[]}=tool.inputSchema;
  for(const key of Object.keys(args))if(!Object.hasOwn(properties,key))fail('Unbekannte Angabe „'+key.slice(0,40)+'“. Die Rolle kommt aus der Anmeldung.');
  for(const key of required)if(args[key]===undefined)fail('Angabe „'+key+'“ fehlt.');
  for(const [key,value] of Object.entries(args)){
    const rule=properties[key];
    if(rule.type==='string'&&(typeof value!=='string'||(rule.maxLength&&value.length>rule.maxLength)||(rule.enum&&!rule.enum.includes(value))))fail('Angabe „'+key+'“ ist ungültig.');
    if(rule.type==='integer'&&(!Number.isInteger(value)||value<(rule.minimum??-Infinity)))fail('Angabe „'+key+'“ muss eine ganze Zahl sein.');
    if(rule.type==='object'&&!isObject(value))fail('Angabe „'+key+'“ muss ein Objekt sein.');
  }
}

const RUN={
  async datenkern_vorschau(db,args){
    const stand=args.stand??'vorschau';
    const live=await loadLiveRelease(db);
    const {angebot,...release}=await loadDraftRelease(db,{scope:stand});
    // Die Fahrzeugliste allein wäre größer als eine Antwort. Einzelne Autos liefert datenkern_eintraege mit „suche“.
    return {stand,...release,angebot:{...angebot,fahrzeuge:{anzahl:angebot.fahrzeuge.length}},live:live?live.revision:null};
  },
  async datenkern_eintraege(db,args){
    const rows=(await db.prepare(`SELECT * FROM ${args.tabelle} WHERE deleted_at IS NULL AND (?1 IS NULL OR id=?1) AND (?2 IS NULL OR instr(lower(id||' '||${DATENKERN_TABLES[args.tabelle].label}),lower(?2))>0) ORDER BY sort_order,id`).bind(args.kennung??null,args.suche??null).all()).results;
    return {tabelle:args.tabelle,eintraege:rows.map(zeileLesbar).map(({updated_by:_by,deleted_by:_deletedBy,deleted_at:_at,...rest})=>rest)};
  },
  async datenkern_text_pruefen(db,args){
    const problems=textProblems(args.text,gepflegteAngaben((await loadDraftRelease(db,{scope:'freigabe'}).catch(()=>null))?.angebot));
    return {problems,ok:problems.length===0};
  },
  async datenkern_entwurf_anlegen(db,args,who,now){
    const version=await createEntry(db,{table:args.tabelle,values:args.werte,actor:who.actor,actorKind:who.actorKind,now});
    return {tabelle:args.tabelle,kennung:args.werte.id,version,status:'entwurf'};
  },
  async datenkern_entwurf_aendern(db,args,who,now){
    const version=await updateEntry(db,{table:args.tabelle,id:args.kennung,version:args.version,changes:args.aenderungen,actor:who.actor,actorKind:who.actorKind,now});
    const row=await db.prepare(`SELECT status FROM ${args.tabelle} WHERE id=?`).bind(args.kennung).first();
    return {tabelle:args.tabelle,kennung:args.kennung,version,status:row?.status??null};
  }
};

const result=data=>({structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}],isError:false});
const failure=message=>({content:[{type:'text',text:message}],isError:true});

/**
 * Führt ein Datenkern-Werkzeug für einen KI-Zugang aus. Betreiber und Mitarbeiter arbeiten im Panel, nicht hier.
 * @param {any} db @param {any} auth mcpAuth(grant) oder kiAssistantAuth() @param {string} name @param {unknown} args
 * @param {{now?:string}} [options]
 */
export async function callDatenkernTool(db,auth,name,args,{now}={}){
  const who=datenkernActor(auth);
  if(!who||who.actorKind!=='ki')return failure('Kein KI-Zugang. Betreiber und Mitarbeiter arbeiten im Panel.');
  const tool=DATENKERN_MCP_TOOLS.find(item=>item.name===name);
  if(!tool)return failure('Unbekanntes Werkzeug.');
  const action=tool.annotations.readOnlyHint?'lesen':'entwurf';
  if(!datenkernAllowed(who,action))return failure(deniedMessage(who,action));
  try{
    checkArguments(tool,args);
    const data=await RUN[/** @type {keyof typeof RUN} */(name)](db,args,who,now??new Date().toISOString());
    if(Buffer.byteLength(JSON.stringify(data))>RESULT_MAX)return failure('Ergebnis zu groß für eine Antwort. Bitte eine Tabelle oder einen Eintrag (kennung) einzeln lesen, bei Fahrzeugen mit suche.');
    return result(data);
  }catch(error){
    const status=Number(error?.status);
    if(Number.isInteger(status)&&status>=400&&status<500)return failure(String(error.message));
    console.error(JSON.stringify({component:'datenkern',event:'mcp_failed',tool:name}));
    return failure('Interner Fehler. Nichts bestätigt.');
  }
}
