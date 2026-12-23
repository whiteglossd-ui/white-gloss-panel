// Datenkern Etappe 2C: KI-Werkzeuge (MCP). Nur lesen, Entwürfe anlegen/ändern und Texte prüfen.
// Kein Veröffentlichen, kein Papierkorb, kein Upload, keine Kundendaten. Einbindung in /mcp: tests/mcp-datenkern.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,createEntry,listChanges} from '../src/datenkern.mjs';
import {DATENKERN_MCP_TOOLS,callDatenkernTool} from '../server/datenkern-mcp.mjs';
import {DATENKERN_MCP_SCOPE,ownerAuth,teamAuth,mcpAuth,kiAssistantAuth,DATENKERN_STAFF_GRANT} from '../server/datenkern-rechte.mjs';

const SEED='2026-12-21T01:00:00.000Z';
const NOW='2026-12-21T02:00:00.000Z';
const ki=()=>mcpAuth({id:'g1',scope:'panel:read '+DATENKERN_MCP_SCOPE});
const faq=(id,values={})=>({id,question:'Wie lange dauert eine Keramikversiegelung?',answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung.',shown_on:[],...values});

async function fixture(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:SEED});
  const tool=(auth,name,args)=>callDatenkernTool(db,auth,name,args,{now:NOW});
  return {db,tool};
}
const text=result=>result.content.map(item=>item.text).join('\n');

test('Werkzeugliste: nur lesen, Entwurf und Textprüfung; strenge Eingaben; in /mcp nur über die Rechte-Datei',()=>{
  assert.deepEqual(DATENKERN_MCP_TOOLS.map(tool=>tool.name),['datenkern_vorschau','datenkern_eintraege','datenkern_text_pruefen','datenkern_entwurf_anlegen','datenkern_entwurf_aendern']);
  for(const tool of DATENKERN_MCP_TOOLS){
    assert.equal(tool.inputSchema.type,'object');
    assert.equal(tool.inputSchema.additionalProperties,false,tool.name);
    assert.ok(!/veroeffentl|freigeb|papierkorb|loesch|lösch|delete|upload|medien|rueckgaengig|zuruecksetz|reihenfolge/i.test(tool.name),tool.name);
    assert.equal(tool.annotations.destructiveHint,false,tool.name);
    const writes=tool.name.startsWith('datenkern_entwurf_');
    assert.equal(tool.annotations.readOnlyHint,!writes,tool.name);
    assert.deepEqual(tool.securitySchemes,[{type:'oauth2',scopes:[writes?DATENKERN_MCP_SCOPE:'panel:read']}]);
    for(const key of ['actor','actorKind','rolle','role','status'])assert.ok(!Object.hasOwn(tool.inputSchema.properties,key),tool.name+' '+key);
    assert.match(tool.description,/Entwurf|Entwürfe|lesen|Liest|prüft/i);
  }
  const create=DATENKERN_MCP_TOOLS.find(tool=>tool.name==='datenkern_entwurf_anlegen');
  assert.ok(!create.inputSchema.properties.tabelle.enum.includes('dk_media'),'Bilder nur über den Upload des Betreibers');
  assert.ok(!create.inputSchema.properties.tabelle.enum.includes('dk_releases'));
  // Seit 23.12.2026 (Lars' Auftrag Punkt 4) eingebunden, aber nur über server/mcp-rechte.mjs und erst nach der Schalter-Prüfung geladen.
  for(const file of ['server/mcp.mjs','server/mcp-tools.mjs','server/mcp-auth.mjs'])assert.ok(!/from '\.\/datenkern-/.test(readFileSync(file,'utf8')),file);
  assert.doesNotMatch(readFileSync('server/mcp-rechte.mjs','utf8'),/^import .*datenkern-(?:mcp|rechte)/m);
});

test('KI legt Entwürfe an und ändert eigene Entwürfe; Protokoll zeigt KI',async t=>{
  const {db,tool}=await fixture(t);
  const created=await tool(ki(),'datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('dauer')});
  assert.equal(created.isError,false,text(created));
  assert.deepEqual(created.structuredContent,{tabelle:'dk_faq',kennung:'dauer',version:1,status:'entwurf'});
  const changed=await tool(ki(),'datenkern_entwurf_aendern',{tabelle:'dk_faq',kennung:'dauer',version:1,aenderungen:{answer:'Je nach Zustand. Wir sagen es dir nach der Prüfung.'}});
  assert.deepEqual([changed.isError,changed.structuredContent],[false,{tabelle:'dk_faq',kennung:'dauer',version:2,status:'entwurf'}]);
  const log=await listChanges(db,{entity:'dk_faq',entityId:'dauer'});
  assert.deepEqual(log.map(entry=>[entry.actor,entry.actor_kind]),[['ki:mcp:g1','ki'],['ki:mcp:g1','ki']]);
  const preview=await tool(ki(),'datenkern_vorschau',{});
  assert.equal(preview.isError,false);
  assert.equal(preview.structuredContent.content.faq[0].answer,'Je nach Zustand. Wir sagen es dir nach der Prüfung.');
  assert.equal(preview.structuredContent.live,null,'V10-Gate zu');
  assert.ok(Buffer.byteLength(JSON.stringify(preview.structuredContent))<=60000,'passt in eine MCP-Antwort');
});

test('B-2 (Lars 22.12.2026): KI über MCP legt keine Preis-, Einstellungs- oder Foto-Entwürfe an, Texte weiter erlaubt',async t=>{
  const {db,tool}=await fixture(t);
  const attempts=[
    {tabelle:'dk_packages',werte:{id:'gold',label:'Gold',base_price_eur:499,lack_surcharge:true}},
    {tabelle:'dk_price_rules',werte:{id:'ki-wachs',kind:'extra',rule_key:'wachs',rule_kind:'extra',stage:'',label:'Wachs',amount_eur:50,from_price:false}},
    {tabelle:'dk_faq',werte:{...faq('foto'),id:'preistext:paket:classic'}},
  ];
  for(const args of attempts){
    const result=await tool(ki(),'datenkern_entwurf_anlegen',args);
    assert.equal(result.isError,true,args.tabelle);
    assert.match(text(result),/nur Lars/,args.tabelle);
  }
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM dk_packages WHERE id='gold'").first()).n,0);
  const allowed=await tool(ki(),'datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('dauer')});
  assert.equal(allowed.isError,false,text(allowed));
});

test('KI kann nicht freigeben, Aktives ändern, Status setzen oder Rollen vortäuschen',async t=>{
  const {db,tool}=await fixture(t);
  const before=(await listChanges(db)).length;
  const active=await tool(ki(),'datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:{...faq('a'),status:'aktiv'}});
  assert.equal(active.isError,true);
  assert.match(text(active),/Status|Entwürfe/);
  const statusChange=await tool(ki(),'datenkern_entwurf_aendern',{tabelle:'dk_opening_hours',kennung:'mo',version:1,aenderungen:{note:'Vorschlag'}});
  assert.equal(statusChange.isError,true,'aktiver Eintrag');
  assert.match(text(statusChange),/nur Entwürfe/);
  for(const [args,message] of [[{tabelle:'dk_faq',werte:faq('b'),actorKind:'betreiber'},/Rolle kommt aus der Anmeldung/],[{tabelle:'dk_faq',werte:faq('c'),rolle:'betreiber'},/Rolle kommt aus der Anmeldung/],
    [{tabelle:'dk_releases',werte:{id:'x'}},/tabelle/],[{tabelle:'dk_media',werte:{id:'bild'}},/tabelle/],[{tabelle:'dk_faq'},/werte/],[[],/Objekt/],
    [{tabelle:'dk_faq',werte:{...faq('e'),updated_by_kind:'betreiber'}},/gibt es hier nicht/]]){
    const result=await tool(ki(),'datenkern_entwurf_anlegen',args);
    assert.equal(result.isError,true,JSON.stringify(args));
    assert.match(text(result),message,JSON.stringify(args));
  }
  for(const name of ['datenkern_veroeffentlichen','datenkern_papierkorb','publish','datenkern_medien_hochladen']){
    const result=await tool(ki(),name,{});
    assert.equal(result.isError,true,name);
    assert.match(text(result),/Unbekanntes Werkzeug/);
  }
  const readOnly=await tool(mcpAuth({id:'g2',scope:'panel:read'}),'datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('d')});
  assert.deepEqual([readOnly.isError,/nur lesen/.test(text(readOnly))],[true,true],'heutige Verbindung (panel:read) schreibt nichts');
  assert.equal((await listChanges(db)).length,before,'nichts gespeichert');
});

test('Nur KI-Zugänge: Betreiber und Mitarbeiter nutzen das Panel, Fremde gar nichts',async t=>{
  const {tool}=await fixture(t);
  for(const auth of [ownerAuth(),teamAuth({id:'m1',enabled:true,permissions:[DATENKERN_STAFF_GRANT]}),null,{via:'mcp',id:'g1',scope:DATENKERN_MCP_SCOPE}]){
    const result=await tool(auth,'datenkern_vorschau',{});
    assert.equal(result.isError,true);
    assert.match(text(result),/Kein KI-Zugang/);
  }
  assert.equal((await tool(kiAssistantAuth(),'datenkern_vorschau',{})).isError,false);
});

test('Faktenwächter über MCP; Ausgaben ohne E-Mail-Adressen und ohne Bearbeiter',async t=>{
  const {db,tool}=await fixture(t);
  const price=await tool(ki(),'datenkern_entwurf_anlegen',{tabelle:'dk_faq',werte:faq('preis',{answer:'Classic ab 149 €.'})});
  assert.equal(price.isError,true);
  assert.match(text(price),/Preise nicht im Freitext/);
  const check=await tool(ki(),'datenkern_text_pruefen',{text:'Wir garantieren Termine am Samstag.'});
  assert.equal(check.isError,false);
  assert.equal(check.structuredContent.problems.length,2);
  assert.deepEqual((await tool(ki(),'datenkern_text_pruefen',{text:'No Compromise. Only Results.'})).structuredContent,{problems:[],ok:true});
  await createEntry(db,{table:'dk_faq',values:faq('mail'),actor:'lars@example.invalid',actorKind:'betreiber',now:NOW});
  const rows=await tool(ki(),'datenkern_eintraege',{tabelle:'dk_faq'});
  assert.equal(rows.isError,false);
  const out=JSON.stringify(rows);
  assert.ok(!out.includes('@'),'keine E-Mail in der Ausgabe');
  assert.ok(!/updated_by"|deleted_by"|deleted_at"/.test(out),'keine Bearbeiter-Felder');
  assert.deepEqual(rows.structuredContent.eintraege.map(row=>[row.id,row.status,row.version,row.updated_by_kind]),[['mail','entwurf',1,'betreiber']]);
  assert.equal((await tool(ki(),'datenkern_eintraege',{tabelle:'dk_gibt_es_nicht'})).isError,true);
});

test('Interne Fehler: keine Details nach außen',async()=>{
  const db={prepare(){throw new Error('SQLITE_IOERR /var/lib/geheim/panel.db');}};
  const result=await callDatenkernTool(db,ki(),'datenkern_vorschau',{},{now:NOW});
  assert.equal(result.isError,true);
  assert.ok(!text(result).includes('geheim'));
  assert.match(text(result),/Interner Fehler/);
});
