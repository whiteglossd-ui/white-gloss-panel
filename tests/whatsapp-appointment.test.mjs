import test from 'node:test';
import assert from 'node:assert/strict';
import {whatsappAppointmentHint} from '../server/whatsapp-appointment.mjs';

const now=Date.parse('2026-12-07T13:00:00Z');
const outgoing={id:'owner1',direction:'outgoing',sendState:'accepted',deliveryStatus:'delivered',messageType:'text',body:'Dienstag um 14 Uhr in Horb. Passt das?',sentAt:'2026-12-07T12:00:00Z'};
const incoming={id:'customer1',direction:'incoming',inboxIncoming:true,messageType:'text',body:'Ja, das passt.',sentAt:'2026-12-07T12:12:00Z'};
test('an accepted owner offer and clear reply produce a Berlin-only hint',()=>{
  const result=whatsappAppointmentHint([outgoing,incoming],now);
  assert.deepEqual(result,{date:'2026-12-08',time:'14:00',start:'2026-12-08T13:00:00.000Z',location:'Horb am Neckar',offerMessageId:'owner1',replyMessageId:'customer1'});
  const photo={direction:'incoming',messageType:'image',body:'',sentAt:'2026-12-07T12:13:00Z'};
  assert.deepEqual(whatsappAppointmentHint([outgoing,incoming,photo],now),result);
  const exact=whatsappAppointmentHint([{...outgoing,body:'Am 12.01.2027 um 14:30 Uhr in Loßburg'},incoming],now);
  assert.equal(exact.location,'Loßburg');assert.equal(exact.start,'2027-01-12T13:30:00.000Z');
});
test('ambiguous, withdrawn, undelivered, elapsed and unauthenticated messages are not evidence',()=>{
  for(const rows of [
    [{...outgoing,sendState:'uncertain'},incoming],
    [{...outgoing,deliveryStatus:'failed'},incoming],
    [outgoing,{...incoming,body:'Ja, aber nur später'}],
    [outgoing,{...incoming,body:'Passt vielleicht'}],
    [outgoing,{...incoming,inboxIncoming:false}],
    [outgoing,{...incoming,sentAt:outgoing.sentAt}],
    [{...outgoing,body:'Dienstag um 14 Uhr oder Mittwoch in Horb'},incoming],
    [{...outgoing,body:'Gestern um 14 Uhr in Horb'},incoming],
    [{...outgoing,body:'Am 31.02.2027 um 14 Uhr in Horb'},incoming],
    [{...outgoing,body:'Am 28.03.2027 um 02:30 Uhr in Horb'},incoming],
    [outgoing,incoming,{...incoming,id:'no',body:'Stopp, ich kann nicht.'}]
  ])assert.equal(whatsappAppointmentHint(rows,now),null,JSON.stringify(rows));
  assert.equal(whatsappAppointmentHint([outgoing,incoming],Date.parse('2026-12-08T14:00:00Z')),null);
});
