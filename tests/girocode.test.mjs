import test from 'node:test';
import assert from 'node:assert/strict';

test('GiroCode uses the current open amount and exact invoice reference only in an eligible EUR account',async()=>{
  const {giroCodePayload}=await import('../public/girocode-data.js');
  const payment={beneficiary:'White Gloss',iban:'DE89 3704 0044 0532 0130 00',reference:'WG-000123'};
  const invoice={status:'open',openCents:14950,payment};
  assert.deepEqual(giroCodePayload(invoice).split('\n'),['BCD','002','1','SCT','','White Gloss','DE89370400440532013000','EUR149.50','','','WG-000123']);
  assert.equal(giroCodePayload({...invoice,status:'paid'}),null);
  assert.equal(giroCodePayload({...invoice,payment:{...payment,iban:'DE88370400440532013000'}}),null);
  assert.equal(giroCodePayload({...invoice,payment:{...payment,reference:'WG-123\nextra'}}),null);
  assert.equal(giroCodePayload({...invoice,payment:{...payment,currency:'USD'}}),null);
});
