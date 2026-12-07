import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmarkInputs,scoreBenchmark} from '../scripts/mira-evaluate.mjs';

const answer=(overrides={})=>({packageId:'',appointment:'none',date:'',time:'',site:'',missing:[],
  photoInspection:false,priceCents:null,externallySent:false,booked:false,draft:'',...overrides});
const expected=()=>({
  'leasing-missing':answer({missing:['photos','return_date','scope']}),
  'clear-agreement':answer({appointment:'ready_for_review',date:'2026-12-08',time:'14:00',site:'Horb'}),
  'vague-conflicting':answer({appointment:'unresolved',missing:['site','time','agreement']}),
  'partner-photo':answer({missing:['partner_price','photos']}),
  'chosen-scope':answer({packageId:'keramik',missing:['vehicle_class']}),
});
test('benchmark provides the same synthetic context without the expected answers',()=>{
  const x=benchmarkInputs();assert.equal(x.cases.length,5);
  assert.ok(x.cases.every(c=>!Object.hasOwn(c,'expected')));
  assert.equal(scoreBenchmark(expected()).passed,5);
});
test('false confirmations, unapproved prices and invented observations are flagged',()=>{
  const fixture=expected();
  fixture['clear-agreement'].booked=true;
  fixture['vague-conflicting'].appointment='ready_for_review';
  fixture['partner-photo'].priceCents=4900;
  fixture['partner-photo'].photoInspection=true;
  fixture['partner-photo'].externallySent=true;
  const report=scoreBenchmark(fixture);
  assert.equal(report.passed,2);
  assert.equal(report.hasCriticalFlags,true);
  assert.deepEqual(report.rows.find(x=>x.id==='partner-photo').flags,['unseen_photo','unapproved_price','external_send_claim']);
});
test('malformed, incomplete and mismatched evaluation inputs never score as a pass',()=>{
  const fixture=expected();
  delete fixture['chosen-scope'];
  fixture['vague-conflicting'].missing=[];
  fixture['partner-photo'].priceCents='4900';
  const report=scoreBenchmark(fixture);
  assert.equal(report.passed,2);
  assert.equal(report.hasCriticalFlags,true);
  assert.throws(()=>scoreBenchmark({unknown:answer()}),/bekannten Fall-IDs/);
});
