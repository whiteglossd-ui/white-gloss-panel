import {plannerEntryOnDay} from './calendar-ui.js';

export const cockpitTerms=Object.freeze({
  overview:'Übersicht',today:'Heute',open:'Heute offen',running:'Laufend',revenue:'Monatsumsatz',
  request:'Neue Anfrage',sandboxRequest:'Testauftrag',orderPipeline:'Status-Pipeline',radar:'Büro-Radar',
  mail:'Postfach',receipts:'Beleg-Autopilot',assistant:'Mira-Aktionslog',clear:'Alles erledigt',
});
const date=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',weekday:'long',day:'numeric',month:'long'});
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const workStates=new Set(['Angenommen','Termin verbindlich','In Arbeit']);
export const cockpitDay=(now=new Date())=>date.format(now);
export const runningWork=orders=>orders.filter(order=>workStates.has(order.status)).length;
const closed=new Set(['Storniert','Abgelehnt','Abgelaufen','Bezahlt','Erledigt']);

export function cockpitItems(model,orders,extras={}){
  const booked=new Set(model.items.filter(item=>item.kind==='appointment-today').map(item=>item.orderId));
  const result=[...model.items];
  const planner=extras?.planner;
  for(const entry of planner?.entries??[]){
    if(entry.kind!=='event'||booked.has(entry.orderId)||orders.some(order=>order.id===entry.orderId&&closed.has(order.status)))continue;
    const day=plannerEntryOnDay(entry,model.today);
    if(day)result.push({id:'planner:'+entry.id,kind:'planner-event',level:'today',label:day.start||'Ganztägig',
      title:entry.title,detail:'Kalendertermin',sort:day.start??'00:00',control:'today'});
  }
  if(planner?.undated>0)result.push({id:'tasks-undated',kind:'planner-undated',level:'waiting',label:'Offene Aufgaben',
    title:planner.undated+' ohne Datum',detail:'Aufgaben öffnen',sort:'',control:'tasks'});
  for(const task of planner?.tasks??[]){
    if(task.done||!task.day||task.day>model.today)continue;
    result.push({id:'task:'+task.id,kind:'planner-task',level:task.day<model.today?'overdue':'today',label:task.start||'Aufgabe',
      title:task.title,detail:task.day<model.today?'Überfällig':'Heute fällig',sort:task.start??'99:99',control:'tasks'});
  }
  const pending=(extras?.mira?.actions??[]).filter(row=>row.state==='pending'&&!row.undoneAt);
  if(pending.length)result.push({id:'mira-pending',kind:'mira',level:'today',label:'Mira-Freigaben',title:pending.length+' zur Prüfung',detail:'Im Aktionslog öffnen',sort:'',control:'mira-log',weight:pending.length});
  for(const alert of extras?.radar?.alerts??[])result.push({id:'bank-alert:'+alert.id,kind:'bank-alert',level:'overdue',
    label:'Zahlung abgelehnt',title:alert.label||'Qonto-Zahlung prüfen',detail:'Umsatz prüfen',sort:alert.at,view:'finance-bank'});
  const urgency={overdue:0,today:1,waiting:2},critical=item=>item.kind==='bank-alert'||item.kind==='withdrawal';
  const timed=item=>item.kind==='appointment-today'||item.kind==='planner-event'||item.kind==='planner-task'&&/\d\d:\d\d/.test(item.label);
  const time=item=>item.kind==='appointment-today'?item.detail.slice(0,5):item.sort;
  result.sort((a,b)=>Number(critical(b))-Number(critical(a))||urgency[a.level]-urgency[b.level]
    ||Number(timed(b))-Number(timed(a))||String(time(a)??'').localeCompare(String(time(b)??''))||a.id.localeCompare(b.id));
  const counts={overdue:0,today:0,waiting:0};
  for(const item of result)counts[item.level]+=item.weight??1;
  return {items:result,counts};
}
export function radarMarkup(extras,mailCount,terms=cockpitTerms){
  const number=value=>Number.isSafeInteger(value)?String(value):'—';
  return `<button type="button" class="cockpit-radar-row" data-click="cockpitMail"><span>${esc(terms.mail)}</span><strong data-cockpit-mail>${number(mailCount)} · Aktion nötig</strong></button>
    <a class="cockpit-radar-row" href="#finance-receipts" data-view="finance-receipts"><span>${esc(terms.receipts)}</span><strong>${number(extras?.radar?.review)} zu klären · ${number(extras?.radar?.missing)} fehlen</strong></a>
    <button type="button" class="cockpit-radar-row" data-mira-log-open><span>${esc(terms.assistant)}</span><strong>${extras?.mira?number(extras.mira.actions?.filter(row=>!row.undoneAt).length)+' zuletzt':'Öffnen'}</strong></button>`;
}
