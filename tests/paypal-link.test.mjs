import test from 'node:test';
import assert from 'node:assert/strict';
import {paypalCheckoutLink,payablePayPalLink} from '../src/paypal-link.mjs';
import {reviewMailHTML,savedBillingAddress} from '../dist/client/invoice-ui.js';

test('PayPal button uses only an allowlisted link with an exact current balance',()=>{
  const url='https://www.paypal.com/ncp/payment/SANDBOX123';
  const order={status:'Erledigt',invoice:{provider:'qonto',id:'invoice',status:'unpaid',totalCents:11900},paypalPayment:{url,invoiceId:'invoice',amountCents:11900}};
  assert.equal(payablePayPalLink(order),url);
  for(const invalid of ['http://paypal.com/ncp/payment/SANDBOX123',url+'?x=1',url+'#x','https://paypal.com@other.example/ncp/payment/SANDBOX123','https://paypal.me/username'])assert.equal(paypalCheckoutLink(invalid),null);
  for(const update of [{status:'Storniert'},{recordsRestriction:{status:'blocked'}},{synthetic:true},{payments:[{amountCents:500}]},{invoice:{...order.invoice,id:'other'}},{invoice:{...order.invoice,status:'paid'}}])assert.equal(payablePayPalLink({...order,...update}),null);
});
test('invoice address is reused without inventing fields and review button is highlighted after dispatch',()=>{
  assert.deepEqual(savedBillingAddress({customer:{billingAddress:'Musterweg 1, 12345 Musterstadt'},source:{address:'Anderer Weg 2'}}),{street:'Musterweg 1',zip:'12345',city:'Musterstadt'});
  assert.deepEqual(savedBillingAddress({source:{address:'Musterweg 1',city:'12345 Musterstadt'}}),{street:'Musterweg 1',zip:'12345',city:'Musterstadt'});
  assert.equal(savedBillingAddress({source:{address:'Musterweg 1',city:'Musterstadt'}}).zip,'');
  const order={invoice:{},reviewMailInfo:{canSend:true,message:'Bereit'},invoiceInfo:{deliveries:[{kind:'copy-1760000000000',state:'sent'}]}};
  assert.match(reviewMailHTML(order),/Rechnung an den Versanddienst übergeben/);
  assert.match(reviewMailHTML(order),/class="primary" data-click="reviewMail"/);
  assert.doesNotMatch(reviewMailHTML({...order,reviewMailInfo:{canSend:false,message:'Einwilligung fehlt'}}),/data-click="reviewMail"/);
});

test('existing customer search fills the booking and leaves already chosen services in place',async t=>{
  const {JSDOM}=await import('jsdom');
  const {manualCreateModal}=await import('../dist/client/manual.js');
  const dom=new JSDOM('<main></main>');
  const oldDoc=globalThis.document,oldWin=globalThis.window;
  globalThis.document=dom.window.document;globalThis.window=dom.window;
  t.after(()=>{globalThis.document=oldDoc;globalThis.window=oldWin;dom.window.close();});
  manualCreateModal({synthetic:false,quickBooking:true,desiredDate:'2030-01-03',
    modal:(_title,html)=>{document.querySelector('main').innerHTML=html;},
    onCustomerSearch:async()=>[{id:'customer-id',name:'Musterkunde'}],
    onCustomerLoad:async()=>({customer:{id:'customer-id',name:'Musterkunde',email:'sample@example.invalid'},vehicles:[{id:'vehicle-id',label:'VW Golf',plate:'TEST-1'}]})});
  const form=document.querySelector('form');
  form.elements.packageId.value='premium';
  const search=form.querySelector('[data-manual-customer-search]');
  search.value='Muster';search.dispatchEvent(new window.Event('input'));
  await new Promise(resolve=>setTimeout(resolve,300));
  form.querySelector('[data-manual-customer-results] button').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(form.elements.customerId.value,'customer-id');
  assert.equal(form.elements.vehicleId.value,'vehicle-id');
  assert.equal(form.elements.name.value,'Musterkunde');
  assert.equal(form.elements.vehicle.value,'VW Golf');
  assert.equal(form.elements.packageId.value,'premium');
  assert.equal(form.elements.desiredDate.value,'2030-01-03');
});
