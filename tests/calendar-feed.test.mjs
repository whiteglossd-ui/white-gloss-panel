import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCalendarFeed} from '../public/calendar-feed.js';
import {calendarWorkspaceHTML,calendarOffsetFor} from '../public/calendar-ui.js';
import {calendarSourcesHTML} from '../public/calendar-sources.js';
import {customerRecordHTML} from '../public/customer-record.js';

test('month, selected day and date range share appointments, tasks and imported calendars',async()=>{
  const day='2026-12-15',order={id:'a',wg:'A1',status:'Angenommen',source:{name:'Mustertermin'},appointment:{start:day+'T09:00:00Z',end:day+'T10:00:00Z'}};
  const task={id:'t',day,title:'Rückruf'},external={id:'ext',allDay:true,start:day,end:'2026-12-17',title:'Besprechung',sourceName:'Team',color:'blue'};
  const api=async path=>path.startsWith('day-planner')?{entries:[],tasks:[task]}:{sources:[{enabled:true}],events:[external],range:{from:day,to:'2026-12-18'}};
  const {events,planner,sources}=await loadCalendarFeed(api,[order],'2026-12-01','2027-01-31',false);
  assert.equal(events.length,3);
  const month=calendarWorkspaceHTML([order],{offset:calendarOffsetFor(day),selectedDay:day,planner:{...planner,feed:events}});
  const range=calendarSourcesHTML({...sources,feed:events});
  for(const name of ['Mustertermin','Rückruf','Besprechung']){
    assert.ok(month.includes(name));
    assert.ok(month.split('class="schedule-day-list"')[1].includes(name));
    assert.ok(range.includes(name));
  }
  assert.equal((month.match(/href="\/api\/calendar.ics/g)??[]).length,1);
});

test('record counts use singular and tenant vocabulary',()=>{
  const record={orders:[{id:'a',documents:[]}],tasks:[],messages:[],history:[],notes:[]};
  const html=customerRecordHTML({record,vehicles:[{}]},{object:'Anlage',objects:'Anlagen'});
  assert.match(html,/1 Auftrag · 1 Anlage/);
  assert.doesNotMatch(html,/Ansicht: bis zu/);
});
