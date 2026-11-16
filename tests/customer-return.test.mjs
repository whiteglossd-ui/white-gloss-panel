import test from 'node:test';
import assert from 'node:assert/strict';
import {customerReturn,customerPath,customerAccountAccess} from '../server/auth.mjs';

const id='ab123456-1234-1234-1234-123456789abc';
test('customer destinations accept only exact customer routes and canonical inquiry anchors',()=>{
 for(const destination of ['/kunde','/kunde#'+id,...['angebot','dokument','rechnung','chat'].map(route=>'/'+route+'/'+'a'.repeat(64))]){
  assert.equal(customerReturn(destination),destination);
  assert.equal(new URL(customerAccountAccess({PANEL_ORIGIN:'https://panel.example.invalid'},destination).url).searchParams.get('returnTo'),destination);
 }
 for(const destination of [null,undefined,{},'/','/auth/password','/vor-ort','https://foreign.example.invalid','//foreign.example.invalid','/\\foreign.example.invalid','/kunde?anfrage='+id,'/kunde#'+id.toUpperCase(),'/kunde#'+id+'\n','/kunde#'+id+'/more','/kunde#'+id+'?extra=1','/kunde#'+id+'#extra','%2Fkunde%23'+id])assert.equal(customerReturn(destination),'/kunde');
 assert.equal(customerPath('/kunde#'+id),false,'inquiry navigation does not become a token route');
});
