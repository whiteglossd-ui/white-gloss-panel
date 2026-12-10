const dayLabel=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const timeLabel=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const shiftCalendarDay=(day,count)=>new Date(Date.parse(day+'T12:00:00Z')+count*86400000).toISOString().slice(0,10);

export function calendarFeed(orders,planner,external){
  const events=[];
  for(const order of orders){
    const appointment=order.appointment;
    if(!appointment?.start||!appointment.end||['Storniert','Abgelehnt','Abgelaufen'].includes(order.status))continue;
    events.push({id:'order:'+order.id,order,title:order.source.name||order.wg,day:dayLabel.format(new Date(appointment.start)),start:timeLabel.format(new Date(appointment.start))});
  }
  for(const entry of planner?.entries??[])events.push(entry);
  for(const task of planner?.tasks??[])events.push({...task,kind:'task',category:'work'});
  for(const event of external??[]){
    const end=new Date(Date.parse(event.end)-1);
    events.push({id:event.id,external:event,title:event.title,kind:'external',day:event.allDay?event.start:dayLabel.format(new Date(event.start)),
      endDay:event.allDay?end.toISOString().slice(0,10):dayLabel.format(end),start:event.allDay?null:timeLabel.format(new Date(event.start))});
  }
  return events.sort((a,b)=>a.day.localeCompare(b.day)||(a.start??'').localeCompare(b.start??'')||a.title.localeCompare(b.title));
}

// The planner endpoint has an inclusive maximum of 43 days. The source endpoint uses an exclusive end.
export async function loadCalendarFeed(api,orders,from,to,synthetic){
  const chunks=[];
  for(let day=from;day<to;day=shiftCalendarDay(day,42)){
    const end=shiftCalendarDay(day,41);
    chunks.push(api('day-planner?'+new URLSearchParams({from:day,to:end<to?end:shiftCalendarDay(to,-1),...(synthetic?{test:'true'}:{})})));
  }
  const [results,sources]=await Promise.all([Promise.all(chunks),synthetic?{events:[],sources:[],range:{from,to}}:api('calendar-sources?'+new URLSearchParams({from,to}))]);
  const unique=key=>[...new Map(results.flatMap(result=>result[key]??[]).map(item=>[item.id,item])).values()];
  const planner={...results[0],entries:unique('entries'),tasks:unique('tasks')};
  const events=calendarFeed(orders,planner,sources.events).filter(item=>item.day<to&&(item.endDay??item.day)>=from);
  return {planner,sources,events};
}
