import {loadCalendarFeed,shiftCalendarDay} from './calendar-feed.js';
import {calendarMonthFirst,calendarToday,calendarWorkspaceHTML,plannerCategories,plannerEntryOnDay} from './calendar-ui.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const berlinDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const iso=date=>date.toISOString().slice(0,10);
const closed=['Storniert','Abgelehnt','Abgelaufen','Bezahlt','Erledigt'];
const empty={entries:[],tasks:[],undated:0};
const briefKey=synthetic=>synthetic?'wg-test-day-briefing-date':'wg-day-briefing-date';
const acknowledged=new Map();
export function plannerRange(offset,today=calendarToday()){
  const first=calendarMonthFirst(offset,today);
  first.setUTCDate(first.getUTCDate()-((first.getUTCDay()+6)%7));
  const last=new Date(first);last.setUTCDate(last.getUTCDate()+41);
  return {from:iso(first),to:iso(last)};
}
export function dailyBriefing(orders,data,today=calendarToday()){
  const booked=new Set(orders.filter(order=>{
    const start=Date.parse(order.appointment?.start);
    return Number.isFinite(start)&&!closed.includes(order.status)&&
      (order.appointment.confirmation||['Termin verbindlich','In Arbeit'].includes(order.status))&&
      berlinDay.format(new Date(start))===today;
  }).map(order=>order.id));
  const appointments=data.entries.filter(entry=>entry.kind==='event'&&!booked.has(entry.orderId))
    .map(entry=>plannerEntryOnDay(entry,today)).filter(Boolean);
  const tasks=data.tasks.filter(task=>task.day===today&&!task.done);
  const next=[...appointments,...tasks].sort((a,b)=>(a.start??'99:99').localeCompare(b.start??'99:99')).slice(0,3)
    .map(({title,start,end,rangeLabel})=>({title,start:start??(rangeLabel?(end?'Bis '+end:'Ganztägig'):start)}));
  return {entryCount:appointments.length,taskCount:tasks.length,undated:data.undated,next};
}

export function acknowledgeBriefing(today,synthetic){
  const key=briefKey(synthetic);
  acknowledged.set(key,today);
  try{localStorage.setItem(key,today);}catch{/* Storage is optional. */}
}

export function briefingHTML(orders,data,today,synthetic){
  if(!data)return '';
  const {entryCount,taskCount,undated,next}=dailyBriefing(orders,data,today);
  if(!entryCount&&!taskCount&&!undated)return '';
  const key=briefKey(synthetic);
  let seen=acknowledged.get(key)===today;
  try{seen||=localStorage.getItem(key)===today;}catch{/* Storage is optional. */}
  const counts=[
    entryCount&&`${entryCount} ${entryCount===1?'Termin':'Termine'}`,
    taskCount&&`${taskCount} ${taskCount===1?'offene Aufgabe':'offene Aufgaben'}`,
    undated&&`<button type="button" class="smallbtn" data-click="tasks">${undated} ohne Datum</button>`
  ].filter(Boolean).join(' · ');
  return `<section class="card planner-briefing${seen?' planner-briefing-seen':''}" aria-labelledby="planner-brief-title">
    <div><h2 id="planner-brief-title">Tagesplanung</h2><p>${counts}</p>
    ${!seen&&next.length?`<ul class="planner-brief-next">${next.map(item=>`<li><strong>${esc(item.start??'Ohne Uhrzeit')}</strong> ${esc(item.title)}</li>`).join('')}</ul>`:''}</div>
    <div class="planner-day-actions"><button type="button" class="smallbtn" data-click="today">Heute anzeigen</button>
    ${!seen&&next.length?'<button type="button" class="smallbtn" data-click="dismissBriefing">Gesehen</button>':''}</div></section>`;
}

export function mountDayPlanner(root,{api,orders,options,linkedOrders=orders}){
  if(!root)return;
  const {offset,selectedDay,synthetic,connectionLabel,mode}=options;
  const suffix=synthetic?'?test=true':'';
  const today=calendarToday(),range=plannerRange(offset,today);
  let data=empty,loading=true,failed=false,request=0,dialog=null;
  function draw(){
    const focused=root.contains(document.activeElement)?document.activeElement:null;
    const token=focused&&[...focused.attributes].filter(attr=>attr.name.startsWith('data-')).map(attr=>[attr.name,attr.value]);
    const status=loading?'<p role="status">Aufgaben und eigene Einträge werden geladen …</p>':failed?'<p role="status">Aufgaben und eigene Einträge konnten nicht geladen werden. <button type="button" class="smallbtn" data-planner-retry>Erneut laden</button></p>':'';
    root.innerHTML=calendarWorkspaceHTML(orders,{offset,selectedDay,synthetic,connectionLabel,mode,planner:{...data,status}});
    if(token?.length)[...root.querySelectorAll('button')].find(button=>token.every(([key,value])=>button.getAttribute(key)===value))?.focus({preventScroll:true});
  }
  async function load(){
    const version=++request;
    try{
      const result=await loadCalendarFeed(api,orders,range.from,shiftCalendarDay(range.to,1),synthetic);
      if(!root.isConnected||version!==request)return;
      data={...result.planner,feed:result.events};failed=false;
    }catch{
      if(!root.isConnected||version!==request)return;
      failed=true;
    }
    loading=false;draw();
  }
  function editor({task=false,item=null,day=today}={}){
    if(dialog?.open)return;
    const existing=Boolean(item),title=task?(existing?'Aufgabe':'Neue Aufgabe'):(existing?'Eintrag bearbeiten':'Neuer Kalendereintrag');
    const orderOptions=linkedOrders.filter(order=>!closed.includes(order.status)||order.id===item?.orderId).map(order=>`<option value="${esc(order.id)}"${order.id===item?.orderId?' selected':''}>${esc([order.wg,order.source.name,order.source.vehicle].filter(Boolean).join(' · '))}</option>`).join('');
    const origin=document.activeElement;
    const box=document.createElement('dialog');dialog=box;box.className='modal planner-editor';box.setAttribute('aria-label',title);
    const date=item?.day??day;
    box.innerHTML=`<div class="modalhead"><h2>${title}</h2><button type="button" data-planner-close aria-label="Schließen">×</button></div><form><div class="modalbody">
      ${task?'':`<div class="grid2"><label>Kategorie<select name="category">${Object.entries(plannerCategories).map(([id,label])=>`<option value="${id}"${id===item?.category?' selected':''}>${label}</option>`).join('')}</select></label><label>Art<select name="kind"><option value="event">Termin / Zeitblock</option><option value="note"${item?.kind==='note'?' selected':''}>Notiz</option></select></label></div>`}
      <label>Titel<input name="title" value="${esc(item?.title)}" required maxlength="200"></label>
      ${task?`<label>Tag<input type="date" name="day" required value="${esc(date)}"></label>`:`<div class="grid2"><label>Startdatum<input type="date" name="day" required value="${esc(date)}"></label><label>Enddatum (optional)<input type="date" name="endDay" aria-describedby="planner-end-day-hint" min="${esc(date)}" value="${esc(item?.endDay&&item.endDay!==date?item.endDay:'')}"></label></div><p id="planner-end-day-hint" class="hint">Das Enddatum zählt mit. Die Uhrzeiten gelten für den ersten und letzten Tag. Für einen eintägigen Eintrag lass das Enddatum leer.</p>`}
      <div class="grid2"><label>${task?'Uhrzeit':'Von'}<input type="time" name="start" value="${esc(item?.start)}"></label>${task?'':`<label>Bis<input type="time" name="end" value="${esc(item?.end)}"></label>`}</div>
      ${!task||!existing||item?.orderId?`<label data-planner-order-field>Auftrag verknüpfen<select name="orderId"><option value="">Kein Auftrag</option>${orderOptions}</select></label>`:''}
      <label>Notiz<textarea name="note" rows="3" maxlength="4000">${esc(item?.note)}</textarea></label>
      ${task?`<label class="check"><input type="checkbox" name="remind"${item?.remind?' checked':''}>Zur Uhrzeit erinnern</label>`:''}
      <p class="hint">Nur im Betreiberpanel sichtbar.</p><p data-planner-message role="status"></p></div>
      <div class="modalfooter"><button type="submit" class="primary">Speichern</button>${existing&&task?`<button type="button" data-planner-toggle>${item.done?'Wieder öffnen':'Erledigt markieren'}</button>`:''}${existing&&!task?'<button type="button" data-planner-delete>Eintrag löschen</button>':''}<button type="button" data-planner-close>Schließen</button></div></form>`;
    document.body.append(box);box.showModal();
    const form=box.querySelector('form'),fields=form.elements,message=box.querySelector('[data-planner-message]');
    let busy=false,confirmDelete=false;
    const showOrder=()=>{if(!task){fields.orderId.disabled=fields.category.value!=='work';box.querySelector('[data-planner-order-field]').hidden=fields.orderId.disabled;}};
    showOrder();fields.category?.addEventListener('change',showOrder);
    if(!task)fields.day.addEventListener('input',()=>{fields.endDay.min=fields.day.value;});
    box.addEventListener('close',()=>{box.remove();dialog=null;if(origin?.isConnected)origin.focus({preventScroll:true});});
    box.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
    async function save(path,payload){
      if(busy)return;
      busy=true;for(const button of box.querySelectorAll('button'))button.disabled=true;
      message.textContent='Wird gespeichert …';
      try{
        const result=await api(path+suffix,payload);
        if(result.ok!==true)throw Error('Speicherung nicht bestätigt.');
        box.close();if(root.isConnected){await load();if(payload.day&&payload.day!==date&&options.onSelect)options.onSelect(payload.day);}
      }catch(error){
        message.textContent=error.status&&error.status<500?error.message:'Speicherung nicht bestätigt. Bitte schließe das Fenster und prüfe den Kalender vor einem erneuten Versuch.';
        if(error.status&&error.status<500)for(const button of box.querySelectorAll('button'))button.disabled=false;
        else for(const button of box.querySelectorAll('[data-planner-close]'))button.disabled=false;
      }finally{busy=false;}
    }
    form.addEventListener('submit',event=>{
      event.preventDefault();event.stopPropagation();
      const values=Object.fromEntries(new FormData(form)),{day,endDay,title,start,note,orderId,category,kind,end}=values;
      if(task)return void save('mailbox/task',{id:item?.id,day,title,body:note,due:day,time:start||null,remind:fields.remind.checked,...(fields.orderId?{orderId:orderId||null}:{})});
      void save('day-planner',{id:item?.id,day,endDay,title,start,end,note,category,kind,orderId});
    });
    box.addEventListener('click',event=>{
      if(event.target.closest('[data-planner-close]')&&!busy)box.close();
      if(event.target.closest('[data-planner-toggle]'))void save('mailbox/task/done',{id:item.id,done:!item.done});
      const remove=event.target.closest('[data-planner-delete]');
      if(remove){if(!confirmDelete){confirmDelete=true;remove.textContent='Löschen bestätigen';message.textContent='Nur der Kalendereintrag wird entfernt. Verknüpfte Aufträge bleiben bestehen.';}else void save('day-planner/delete',{id:item.id});}
    });
    fields.title.focus();
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.hasAttribute('data-planner-retry')){void load();return;}
    const {plannerNew,plannerTask,plannerOpen,plannerKind}=button.dataset;
    if(plannerNew||plannerTask)return editor({day:plannerNew??plannerTask,task:Boolean(plannerTask)});
    if(plannerOpen){const task=plannerKind==='task',item=(task?data.tasks:data.entries).find(entry=>entry.id===plannerOpen);if(item)editor({task,item});}
  });
  draw();void load();
}
