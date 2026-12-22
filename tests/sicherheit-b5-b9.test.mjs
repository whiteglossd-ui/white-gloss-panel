// Antigravity B-6 und B-7 (Lars 22.12.2026): Editor strikt nur Lars, auch für Texte und FAQ; KI überschreibt keine fremden Entwürfe.
// Synthetische Daten, keine Kundendaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {applyDatenkernSchema,seedDatenkern,createEntry,updateEntry} from '../src/datenkern.mjs';

const owner={actor:'betreiber@example.invalid',actorKind:'betreiber'};
const ki={actor:'ki-assistent',actorKind:'ki'};
const kiZwei={actor:'ki:mcp-zweiter-client',actorKind:'ki'};
const staff={actor:'mitarbeiter@example.invalid',actorKind:'mitarbeiter'};
const T=minute=>`2026-12-22T06:${String(minute).padStart(2,'0')}:00.000Z`;
const faq=(id,values={})=>({id,question:'Wie lange dauert eine Innenreinigung?',answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung.',shown_on:[],...values});
const status=(code,pattern)=>error=>error.status===code&&(!pattern||pattern.test(error.message));
async function fixture(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:T(1)});
  return db;
}

test('B-6: Mitarbeiter legen auch für Texte und FAQ keine Entwürfe an und ändern keine',async t=>{
  const db=await fixture(t);
  await assert.rejects(createEntry(db,{table:'dk_faq',values:faq('mitarbeiter-faq'),...staff,now:T(2)}),status(403,/nur Lars/));
  await assert.rejects(createEntry(db,{table:'dk_contents',values:{id:'mitarbeiter-text',kind:'baustein',title:'Hinweis',body:'Ein kurzer Text.'},...staff,now:T(2)}),status(403,/nur Lars/));
  const version=await createEntry(db,{table:'dk_faq',values:faq('lars-faq'),...owner,now:T(3)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'lars-faq',version,changes:{answer:'Geändert vom Mitarbeiter.'},...staff,now:T(4)}),status(403,/nur Lars/));
  assert.equal(await updateEntry(db,{table:'dk_faq',id:'lars-faq',version,changes:{answer:'Geändert von Lars.'},...owner,now:T(5)}),version+1,'Lars bleibt frei');
});

test('B-7: KI ändert nur eigene Entwürfe, nie die von Lars, System oder einer anderen KI',async t=>{
  const db=await fixture(t);
  // Entwurf von Lars
  const lars=await createEntry(db,{table:'dk_faq',values:faq('lars-entwurf'),...owner,now:T(2)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'lars-entwurf',version:lars,changes:{answer:'KI überschreibt Lars.'},...ki,now:T(3)}),status(403,/eigene Entwürfe/));
  // eigener Entwurf der KI: erlaubt
  const eigen=await createEntry(db,{table:'dk_faq',values:faq('ki-entwurf'),...ki,now:T(4)});
  const neu=await updateEntry(db,{table:'dk_faq',id:'ki-entwurf',version:eigen,changes:{answer:'KI verbessert den eigenen Entwurf.'},...ki,now:T(5)});
  assert.equal(neu,eigen+1);
  // andere KI darf ihn nicht überschreiben
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'ki-entwurf',version:neu,changes:{answer:'Zweite KI überschreibt.'},...kiZwei,now:T(6)}),status(403,/eigene Entwürfe/));
  // hat Lars den KI-Entwurf angefasst, ist er nicht mehr der KI
  const larsDanach=await updateEntry(db,{table:'dk_faq',id:'ki-entwurf',version:neu,changes:{answer:'Lars hat nachgebessert.'},...owner,now:T(7)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'ki-entwurf',version:larsDanach,changes:{answer:'KI überschreibt Lars.'},...ki,now:T(8)}),status(403,/eigene Entwürfe/));
});

test('B-7: KI überschreibt keine vom System angelegten Entwürfe (Textpaket #125)',async t=>{
  const db=await fixture(t);
  const systemEntwurf=await createEntry(db,{table:'dk_faq',values:faq('system-entwurf'),actor:'system:vorlage',actorKind:'system',now:T(2)});
  await assert.rejects(updateEntry(db,{table:'dk_faq',id:'system-entwurf',version:systemEntwurf,changes:{answer:'KI überschreibt die Vorlage.'},...ki,now:T(3)}),status(403,/eigene Entwürfe/));
});
