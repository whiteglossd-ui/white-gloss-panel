import test from 'node:test';
import assert from 'node:assert/strict';
import {cockpitItems,runningWork} from '../dist/client/chef-cockpit.mjs';

test('Today coalesces linked appointments, orders critical work before times and counts live approvals only',()=>{
  const today='2026-12-09';
  const base={today,items:[{id:'appt',kind:'appointment-today',orderId:'one',level:'today',label:'Termin heute',detail:'09:30',sort:today+'T08:30:00Z'}]};
  const extras={planner:{entries:[
    {id:'duplicate',orderId:'one',day:today,kind:'event',title:'Doppelter Termin',start:'09:30'},
    {id:'independent',day:today,kind:'event',title:'Besprechung',start:'08:15'},
  ],tasks:[{id:'done',day:today,done:true},{id:'overdue',day:'2026-12-08',title:'Aufgabe'}]},
    radar:{alerts:Array.from({length:8},(_,index)=>({id:2+index,label:'Karte',at:today}))},
    mira:{actions:[{id:3,state:'pending'},{id:4,state:'pending',undoneAt:today},{id:5,state:'done'}]}};
  const result=cockpitItems(base,[{id:'one',status:'In Arbeit'}],extras);
  assert.deepEqual(result.items.map(item=>item.id),['bank-alert:2','task:overdue','planner:independent','appt','mira-pending']);
  assert.equal(result.items.find(item=>item.alerts)?.alerts.length,8);
  assert.deepEqual(result.counts,{overdue:2,today:3,waiting:0});
  assert.deepEqual(cockpitItems(base,[],null).items,base.items);
  assert.equal(runningWork([{status:'In Arbeit'},{status:'Angenommen'},{status:'Angebot offen'},{status:'Erledigt'}]),2);
});
