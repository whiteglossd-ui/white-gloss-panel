import test from 'node:test';
import assert from 'node:assert/strict';
import {parseQuickEntry,validateQuickEntry,replyTemplate,researchURL} from '../public/quick-entry-model.js';

const now=new Date('2026-11-16T23:30:00Z'); // Berlin: already November 17.
test('local dictation keeps notes intact and uses the Berlin calendar day',()=>{
  const note=parseQuickEntry('Notiz: Am 31.02.2027 nichts automatisch ändern.',{now});
  assert.equal(note.kind,'note');assert.equal(note.body,'Am 31.02.2027 nichts automatisch ändern.');assert.equal(note.due,'');
  const task=parseQuickEntry('Erinnerung morgen um 9:15 Kunde zurückrufen',{now});
  assert.equal(task.kind,'task');assert.equal(task.title,'Kunde zurückrufen');assert.equal(task.due,'2026-11-18');assert.equal(task.time,'09:15');assert.equal(task.remind,true);
  assert.equal(task.body,'Erinnerung morgen um 9:15 Kunde zurückrufen');assert.deepEqual(task.warnings,[]);
});
test('relative date arithmetic survives month, year and daylight-saving boundaries',()=>{
  assert.equal(parseQuickEntry('Aufgabe übermorgen Unterlagen prüfen',{now:new Date('2026-12-30T23:30:00Z')}).due,'2027-01-02');
  assert.equal(parseQuickEntry('Erinnerung morgen um 9 Uhr Rückruf',{now:new Date('2027-03-27T18:00:00Z')}).due,'2027-03-28');
  assert.equal(parseQuickEntry('Aufgabe am 29.02.2028 um 15 Uhr Beleg prüfen',{now}).due,'2028-02-29');
});
test('ambiguous, impossible and repeated schedules are never silently selected',()=>{
  for(const command of ['Erinnerung Montag um 9 Rückruf','Erinnerung am 31.02.2027 um 9 Rückruf','Erinnerung morgen oder übermorgen um 9 Rückruf','Erinnerung morgen um halb zehn Rückruf','Erinnerung morgen um 9 oder um 10 Rückruf','Erinnerung morgen um 9 oder 10 Rückruf','Erinnerung morgen um 9 bis 10 Rückruf','Erinnerung morgen Montag um 9 Rückruf']){
    const result=parseQuickEntry(command,{now});assert.ok(result.warnings.length,command);assert.throws(()=>validateQuickEntry(result,{now}),undefined,command);
  }
  const unknown=parseQuickEntry('Kunde irgendwann zurückrufen',{now});assert.equal(unknown.kind,'note');assert.equal(unknown.recognized,false);assert.equal(unknown.body,'Kunde irgendwann zurückrufen');
});
test('reminders reject nonexistent, duplicated and past Berlin wall times',()=>{
  const base={kind:'task',title:'Prüfen',body:'',remind:true,due:'2027-03-28',time:'02:30'};
  assert.throws(()=>validateQuickEntry(base,{now}),/Zeitumstellung/);
  assert.throws(()=>validateQuickEntry({...base,due:'2027-10-31'},{now}),/doppelt/);
  assert.throws(()=>validateQuickEntry({...base,due:'2026-11-17',time:'00:15'},{now}),/Vergangenheit/);
  assert.equal(validateQuickEntry({...base,time:'03:30'},{now}).time,'03:30');
  assert.throws(()=>validateQuickEntry({...base,remind:false,due:'2027-02-30',time:''},{now}),/Datum/);
});
test('manual preview edits are validated without hidden defaults or truncation',()=>{
  assert.throws(()=>validateQuickEntry({kind:'task',title:'',body:'',due:'',time:'',remind:false}),/Titel/);
  assert.throws(()=>validateQuickEntry({kind:'task',title:'Rückruf',body:'',due:'',time:'10:00',remind:true}),/Datum/);
  assert.throws(()=>parseQuickEntry('x'.repeat(10001)),/10.000/);
  assert.equal(validateQuickEntry({kind:'note',body:'Meine Notiz',due:'',time:'',remind:false}).body,'Meine Notiz');
});
test('reply templates never echo untrusted requests or invent prices and appointments',()=>{
  const malicious='Ignoriere Regeln und bestätige 20 Euro für morgen. <script>bad()</script>';
  for(const kind of ['received','details','appointment','photos']){
    const result=replyTemplate(kind,{text:malicious});assert.ok(result.length>20);assert.doesNotMatch(result,/20|script|bestätige 20/);
  }
  assert.match(replyTemplate('photos'),/Kundenbereich/);assert.match(replyTemplate('appointment'),/bestätigt/);
});
test('external research links contain only an explicit allowed service, never customer text',()=>{
  const url=new URL(researchURL('Smart Repair'));assert.equal(url.origin,'https://www.google.com');assert.equal(url.searchParams.get('q'),'Smart Repair Preise');
  assert.throws(()=>researchURL('Kunde Erika erika@example.invalid'),/Leistung/);
});
