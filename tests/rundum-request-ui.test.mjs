import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {rundumRequestHTML} from '../public/rundum-request.js';
import {systemStatusHTML} from '../public/system-status.js';

test('Rundum request displays all selected wishes without implying a zero repair price or confirmed date',()=>{
 const dom=new JSDOM(rundumRequestHTML({requestKind:'rundum-service',requestedServices:['Smart Repair','Felgenreparatur'],vehicleMake:'<Test>',vehicleModel:'Modell',pickupRequested:true,desiredDate:'2027-01-20'})),text=dom.window.document.body.textContent;
 assert.match(text,/Smart Repair · Felgenreparatur/);assert.match(text,/<Test> Modell/);assert.match(text,/Gewünscht/);assert.match(text,/nicht bestätigt/);assert.match(text,/Arbeiten erst nach Kundenfreigabe/);assert.doesNotMatch(text,/0,00/);assert.equal(dom.window.document.querySelector('test'),null);dom.window.close();
 assert.equal(rundumRequestHTML({requestKind:'booking'}),'');
});
test('receipt email ledger separates provider acceptance from delivery and offers a guarded retry',()=>{
 const html=systemStatusHTML({orders:[],settings:{},mailJobs:[{id:'receipt-unknown',kind:'website-receipt',state:'unknown'},{id:'receipt-accepted',kind:'website-receipt',state:'sent',provider_id:'synthetic-provider'}]}),dom=new JSDOM(html);
 const rows=[...dom.window.document.querySelectorAll('.system-mail-table tbody tr')];
 assert.match(rows[0].textContent,/Anfrageeingang & Kundenzugang/);assert.ok(rows[0].querySelector('[data-mail-retry]'));assert.ok(rows[1].querySelector('[data-mail-check]'));assert.equal(rows[1].querySelector('[data-mail-retry]'),null);assert.doesNotMatch(rows[1].textContent,/Zugestellt/);dom.window.close();
});
