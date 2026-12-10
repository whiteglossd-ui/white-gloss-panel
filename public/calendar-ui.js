import {calendarFeed} from './calendar-feed.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const berlinDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const berlinTime=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const monthName=new Intl.DateTimeFormat('de-DE',{month:'long',year:'numeric',timeZone:'UTC'});
const fullDay=new Intl.DateTimeFormat('de-DE',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const shortDay=new Intl.DateTimeFormat('de-DE',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
const plannerDate=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeZone:'UTC'});
const utcDay=value=>new Date(value+'T12:00:00Z');
const isoDay=date=>date.toISOString().slice(0,10);
const validDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value??'')&&Number.isFinite(Date.parse(value+'T12:00:00Z'));
const duration=order=>order.appointment?.duration??Math.max(0,Math.round((Date.parse(order.appointment?.end??'')-Date.parse(order.appointment?.start??''))/60000));
const confirmed=order=>Boolean(order.appointment?.confirmation)||['Termin verbindlich','In Arbeit','Erledigt','Bezahlt'].includes(order.status);
const durationText=minutes=>minutes>=60?`${Math.floor(minutes/60)} Std.${minutes%60?` ${minutes%60} Min.`:''}`:`${minutes} Min.`;
export const calendarToday=()=>berlinDay.format(new Date());
export function calendarMonthFirst(offset=0,today=calendarToday()){
  const current=utcDay(today);
  return new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()+offset,1,12));
}
export function calendarOffsetFor(day,today=calendarToday()){
  const current=utcDay(today),target=utcDay(day);
  return (target.getUTCFullYear()-current.getUTCFullYear())*12+target.getUTCMonth()-current.getUTCMonth();
}
function eventChip(order,planning=false){
  const appointment=order.appointment,proposed=!confirmed(order),state=order.status==='In Arbeit'?'running':['Erledigt','Bezahlt'].includes(order.status)?'done':proposed?'proposed':'confirmed';
  const name=order.source.name||'Ohne Namen',vehicle=order.source.vehicle||'Fahrzeug nicht angegeben';
  return `<button type="button" class="schedule-event ${state}${planning?' planner-work':''}" data-order="${esc(order.id)}" aria-label="${esc(`${berlinTime.format(new Date(appointment.start))} Uhr, ${name}, ${vehicle}, ${proposed?'Terminvorschlag':order.status}. Auftrag öffnen`)}"><time datetime="${esc(appointment.start)}">${berlinTime.format(new Date(appointment.start))}</time><span>${esc(name)}</span></button>`;
}
function calendarOrderFiles(order){
  const kinds=[['acceptance',order.acceptance,'Auftragsbestätigung'],['intake',order.intake,'Annahmeprotokoll'],['return',order.return,'Rückgabeprotokoll']];
  return kinds.filter(([,doc])=>doc).map(([kind,,name])=>`<a class="smallbtn" data-file-preview="application/pdf" data-file-name="${name}.pdf" href="/api/protocol/pdf?id=${encodeURIComponent(order.id)}&amp;kind=${kind}">${name}</a>`).join('');
}
function dayEvent(order,planning=false){
  const appointment=order.appointment,proposed=!confirmed(order),minutes=duration(order),name=order.source.name||'Ohne Namen';
  return `<button type="button" class="schedule-detail ${proposed?'proposed':''}${planning?' planner-work':''}" data-order="${esc(order.id)}"><span class="schedule-detail-time"><strong>${berlinTime.format(new Date(appointment.start))}</strong><small>bis ${berlinTime.format(new Date(appointment.end))}</small></span><span class="schedule-detail-main"><strong>${esc(name)}</strong><span>${esc(order.source.vehicle||'Fahrzeug nicht angegeben')}</span><small>${esc([order.wg,minutes?durationText(minutes):'',appointment.delivery].filter(Boolean).join(' · '))}</small></span><span class="schedule-detail-state">${esc((planning?'Auftrag · ':'')+(proposed?'Vorschlag':order.status))}</span></button>`+calendarOrderFiles(order);
}
export function plannerEntryOnDay(entry,day){
  const endDay=entry.endDay??entry.day;
  if(day<entry.day||day>endDay)return null;
  if(endDay===entry.day)return entry;
  return {...entry,day,start:day===entry.day?entry.start:null,end:day===endDay?entry.end:null,
    rangeLabel:plannerDate.format(utcDay(entry.day))+' – '+plannerDate.format(utcDay(endDay))};
}
export const plannerCategories=Object.freeze({work:'Arbeit','bad-seven':'Bad Seven',private:'Privat'});
const plannerKind=item=>({task:'Aufgabe',note:'Notiz',event:item.orderId?'Auftragsblock':'Termin'})[item.kind];
const plannerClass=item=>Object.hasOwn(plannerCategories,item.category)?'planner-'+item.category:'planner-work';
const plannerLegend=()=>Object.entries(plannerCategories).map(([key,label])=>`<span><i class="planner-${key}"></i>${label}</span>`).join('');
function plannerChip(item){
  if(item.external)return `<span class="schedule-event"><time>${esc(item.start)}</time><span>${esc(item.title)}</span></span>`;
  return `<button type="button" class="schedule-event ${plannerClass(item)}" data-planner-open="${esc(item.id)}" data-planner-kind="${esc(item.kind)}" aria-label="${esc([item.start,plannerCategories[item.category],plannerKind(item),item.title,item.rangeLabel].filter(Boolean).join(' · '))}"><time>${esc(item.start??'–')}</time><span>${esc(item.title)}</span></button>`;
}
function plannerDetail(item){
  if(item.external)return `<article class="schedule-detail"><time>${esc(item.start??'Ganztägig')}</time><strong>${esc(item.title)}</strong><small>${esc(item.external.sourceName)}</small></article>`;
  return `<article class="planner-row ${plannerClass(item)}${item.done?' planner-done':''}"><button type="button" class="schedule-detail" data-planner-open="${esc(item.id)}" data-planner-kind="${esc(item.kind)}"><span class="schedule-detail-time"><strong>${esc(item.start??(item.rangeLabel?(item.end?'Bis '+item.end:'Ganztägig'):'Ohne Uhrzeit'))}</strong>${item.start&&item.end?`<small>bis ${esc(item.end)}</small>`:''}</span><span class="schedule-detail-main"><strong>${esc(item.title)}</strong>${item.note?`<span class="planner-note">${esc(item.note)}</span>`:''}<small>${esc([plannerCategories[item.category],plannerKind(item),item.rangeLabel,item.wg,item.done?'Erledigt':''].filter(Boolean).join(' · '))}</small></span></button>${item.orderId?`<button type="button" class="smallbtn" data-order="${esc(item.orderId)}">Auftrag öffnen</button>`:''}</article>`;
}
export function calendarWorkspaceHTML(orders,{offset=0,selectedDay='',synthetic=false,connectionLabel='Privater Kalenderexport verfügbar',mode='month',planner=null}={}){
  const today=calendarToday(),first=calendarMonthFirst(offset,today),monthKey=isoDay(first).slice(0,7);
  const feed=planner?.feed??calendarFeed(orders,planner,[]);
  const appointments=feed.filter(item=>item.order).map(item=>item.order);
  const byDay=new Map();
  const gridStart=new Date(first);gridStart.setUTCDate(gridStart.getUTCDate()-((first.getUTCDay()+6)%7));
  const daysInMonth=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  const cellsNeeded=Math.max(35,7*Math.ceil((((first.getUTCDay()+6)%7)+daysInMonth)/7));
  const gridDays=Array.from({length:cellsNeeded},(_,index)=>{const date=new Date(gridStart);date.setUTCDate(date.getUTCDate()+index);return date;});
  for(const date of gridDays){
    const key=isoDay(date);
    byDay.set(key,feed.map(item=>plannerEntryOnDay(item,key)).filter(Boolean));
  }
  const sortItems=(a,b)=>(a.start??'00:00').localeCompare(b.start??'00:00')||Number(Boolean(a.done))-Number(Boolean(b.done));
  for(const items of byDay.values())items.sort(sortItems);
  const monthItems=[...byDay.keys()].filter(key=>key.startsWith(monthKey)).sort().flatMap(key=>byDay.get(key));
  const monthCount=new Set(monthItems.map(item=>item.order?'order:'+item.order.id:item.kind+':'+item.id)).size;
  const monthOrders=appointments.filter(order=>berlinDay.format(new Date(order.appointment.start)).startsWith(monthKey));
  const monthMinutes=monthOrders.reduce((sum,order)=>sum+duration(order),0);
  const chosen=validDay(selectedDay)&&selectedDay.startsWith(monthKey)?selectedDay:offset===0?today:monthKey+'-01';
  const selectedItems=byDay.get(chosen)??[],selectedOrders=selectedItems.flatMap(item=>item.order?[item.order]:[]),selectedMinutes=selectedOrders.reduce((sum,order)=>sum+duration(order),0);
  // Auf dem Handy sind die Termine im Monatsfeld nur Punkte: nicht bedienbar und nicht in der Tab-Reihenfolge.
  // Das Tagesfeld wählt den Tag, die Aufträge öffnet man in der Tagesliste darunter.
  const compact=Boolean(globalThis.matchMedia?.('(max-width:760px)').matches);
  const cells=gridDays.map(date=>{
    const key=isoDay(date),items=byDay.get(key)??[],outside=key.slice(0,7)!==monthKey,dayOffset=offset+(outside?(key<monthKey+'-01'?-1:1):0);
    const label=`${fullDay.format(date)}, ${items.length?`${items.length} ${planner?(items.length===1?'Eintrag':'Einträge'):(items.length===1?'Termin':'Termine')}`:'keine Einträge'}`;
    const markers=compact&&planner?[...new Map(items.map(item=>[item.category??'work',item])).keys()].map(category=>items.find(item=>(item.category??'work')===category)):[];
    const visible=(markers.length>1?[...markers,...items.filter(item=>!markers.includes(item))]:items).slice(0,3);
    return `<div class="schedule-cell${outside?' outside':''}${key===today?' today':''}${key===chosen?' selected':''}" role="gridcell"><button type="button" class="schedule-date" data-click="calendarDay" data-day="${key}" data-offset="${dayOffset}" aria-label="${esc(label)}" aria-pressed="${key===chosen}"><span>${date.getUTCDate()}</span>${items.length?`<small>${items.length}</small>`:''}</button><div class="schedule-events"${compact?' inert':''}>${visible.map(item=>item.order?eventChip(item.order,Boolean(planner)):plannerChip(item)).join('')}${items.length>3?`<button type="button" class="schedule-more" data-click="calendarDay" data-day="${key}" data-offset="${dayOffset}">+ ${items.length-3} weitere</button>`:''}</div></div>`;
  }).join('');
  const selectedDate=utcDay(chosen),monthText=monthName.format(first);
  const viewSwitch=`<div class="schedule-view-toggle" aria-label="Kalenderdarstellung"><button type="button" data-click="calendarMode" data-mode="month" aria-pressed="${mode==='month'}">Monat</button><button type="button" data-click="calendarMode" data-mode="agenda" aria-pressed="${mode==='agenda'}">Agenda</button></div>`;
  const agenda=monthItems.length?monthItems.map(item=>`<article class="schedule-agenda-row"><time datetime="${item.day}">${esc(shortDay.format(utcDay(item.day)))}</time>${item.order?dayEvent(item.order,Boolean(planner)):plannerDetail(item)}</article>`).join(''):`<div class="schedule-empty"><strong>In diesem Monat sind keine Termine eingetragen.</strong><button class="button" data-click="bookNow" data-day="${chosen}">Sofort buchen</button></div>`;
  return `<section class="schedule-calendar${planner?' schedule-planner':''}" aria-labelledby="schedule-month-title"><header class="schedule-commandbar"><div><h2 id="schedule-month-title">${esc(monthText)}</h2><p>${planner?`${monthCount} ${monthCount===1?'Eintrag':'Einträge'}`:`${monthOrders.length} ${monthOrders.length===1?'Termin':'Termine'} · ${durationText(monthMinutes)} geplant`}</p></div><div class="schedule-actions">${viewSwitch}<div class="schedule-pager" aria-label="Monat wechseln"><button type="button" data-click="prevMonth" aria-label="Voriger Monat">←</button><button type="button" data-click="today">Heute</button><button type="button" data-click="nextMonth" aria-label="Nächster Monat">→</button></div><button class="button primary" ${planner?`data-planner-new="${chosen}"`:`data-click="bookNow" data-day="${chosen}"`}>+ Termin</button><details class="context-actions"><summary aria-label="Kalenderaktionen">⋯</summary><div class="context-options">${planner?`<button data-click="bookNow" data-day="${chosen}">Auftrag mit Termin buchen</button>`:''}<a href="/api/calendar.ics${synthetic?'?test=true':''}" data-file-preview="text/calendar" data-file-name="Kalender.ics">Kalenderdatei öffnen</a></div></details></div></header>${mode==='agenda'?`<div class="schedule-agenda" aria-label="Termine im ${esc(monthText)}">${agenda}</div>${planner?'<div class="schedule-body schedule-under-agenda">':''}`:`<div class="schedule-body"><div class="schedule-month"><div class="schedule-weekdays" role="row">${['Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag'].map((day,index)=>`<div role="columnheader"><span class="schedule-weekday-full">${day}</span><span class="schedule-weekday-short">${['Mo','Di','Mi','Do','Fr','Sa','So'][index]}</span></div>`).join('')}</div><div class="schedule-grid" role="grid" aria-label="${esc(monthText)}">${cells}</div><div class="schedule-legend" aria-label="Legende">${planner?plannerLegend():'<span><i class="confirmed"></i>Bestätigt</span><span><i class="proposed"></i>Vorschlag</span><span><i class="running"></i>In Arbeit</span>'}</div></div>`}${mode!=='agenda'||planner?`<aside class="schedule-day" aria-labelledby="schedule-day-title"><header><h3 id="schedule-day-title">${esc(fullDay.format(selectedDate))}</h3><p>${planner?`${selectedItems.length} ${selectedItems.length===1?'Eintrag':'Einträge'}`:selectedOrders.length?`${selectedOrders.length} ${selectedOrders.length===1?'Termin':'Termine'} · ${durationText(selectedMinutes)}`:'Keine Termine eingeplant'}</p>${planner?`<div class="planner-day-actions"><button type="button" class="button" data-planner-new="${chosen}">+ Eintrag</button><button type="button" class="button" data-planner-task="${chosen}">+ Aufgabe</button></div>${planner.status??''}`:''}</header><div class="schedule-day-list">${selectedItems.length?selectedItems.map(item=>item.order?dayEvent(item.order,Boolean(planner)):plannerDetail(item)).join(''):`<div class="schedule-empty"><strong>Der Tag ist noch frei.</strong><p>${planner?'Plane einen Termin, eine Notiz oder eine Aufgabe.':'Bestehende Aufträge bleiben unverändert. Eine neue Buchung erstellst du direkt hier im Panel.'}</p><button class="button" data-click="bookNow" data-day="${chosen}">Sofort buchen</button></div>`}</div><footer><span class="schedule-connection">${esc(connectionLabel)}</span></footer></aside></div>`:''}</section>`;
}
