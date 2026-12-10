import {berlinISO} from '../../../src/domain.mjs';
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'});
const after=day=>new Date(Date.parse(day+'T12:00Z')+86400000).toISOString().slice(0,10);
export async function busyIntervals(env,synthetic,start,end,excludeOrder=''){
  const first=date.format(new Date(start)),last=date.format(new Date(Date.parse(end)-1));
  const orders=(await env.DB.prepare('SELECT start,end FROM appointments a JOIN orders o ON o.id=a.order_id WHERE o.synthetic=? AND a.order_id<>? AND a.start<? AND a.end>?')
    .bind(Number(synthetic),excludeOrder,end,start).all()).results;
  const entries=(await env.DB.prepare("SELECT day,end_day,start,end FROM day_planner_entries WHERE synthetic=? AND day<=? AND COALESCE(end_day,day)>=? AND kind='event'")
    .bind(Number(synthetic),last,first).all()).results;
  const periods=[...orders,...entries.map(entry=>({start:berlinISO(entry.day+'T'+(entry.start||'00:00')),end:entry.end?berlinISO((entry.end_day||entry.day)+'T'+entry.end):berlinISO(after(entry.end_day||entry.day)+'T00:00')}))];
  if(!synthetic){
    const events=(await env.DB.prepare('SELECT e.start,e.end,e.all_day FROM calendar_cached_events e JOIN calendar_sources s ON s.id=e.source_id WHERE s.enabled=1 AND ((e.all_day=1 AND e.start<=? AND e.end>?) OR (e.all_day=0 AND e.start<? AND e.end>?))')
      .bind(last,first,end,start).all()).results;
    periods.push(...events.map(e=>e.all_day?{start:berlinISO(e.start+'T00:00'),end:berlinISO(e.end+'T00:00')}:e));
  }
  return periods.filter(p=>Date.parse(p.start)<Date.parse(end)&&Date.parse(p.end)>Date.parse(start));
}
