import {taskSourcePath} from './task-source.js';
const memory=new Set();let disposeActive=()=>{};
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const taskAlarmKey=task=>[task.id,task.due,task.time].join('|');
export function dueTaskAlarms(tasks,now=new Date()){
  const local=clock.format(now).replace(' ','T');
  return tasks.filter(task=>task.remind&&!task.done&&/^\d{4}-\d{2}-\d{2}$/.test(task.due??'')&&/^([01]\d|2[0-3]):[0-5]\d$/.test(task.time??'')&&task.due+'T'+task.time<=local);
}
function play(important=false){
  const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return ()=>{};
  const context=new Audio();
  const notes=important?[[880,0],[880,.35],[660,.7],[880,1.15],[880,1.5],[660,1.85]]:[[880,0],[660,.28]];
  for(const [frequency,start] of notes){const oscillator=context.createOscillator(),gain=context.createGain();oscillator.frequency.value=frequency;gain.gain.setValueAtTime(.0001,context.currentTime+start);gain.gain.exponentialRampToValueAtTime(important?.28:.14,context.currentTime+start+.02);gain.gain.exponentialRampToValueAtTime(.0001,context.currentTime+start+.26);oscillator.connect(gain).connect(context.destination);oscillator.start(context.currentTime+start);oscillator.stop(context.currentTime+start+.28);}
  const close=()=>{void context.close().catch(()=>{});};const timer=setTimeout(close,important?2500:800);return ()=>{clearTimeout(timer);close();};
}
export function mountTaskAlarms(root,{tasks,notify,synthetic=false}){
  disposeActive();if(synthetic)return {check:()=>{},dispose:()=>{}};
  const storageKey='wg-task-reminders-v1';let stopped=false,stopSound=()=>{};
  try{for(const key of JSON.parse(localStorage.getItem(storageKey)||'[]'))if(typeof key==='string'&&key.length<100)memory.add(key);}catch{/* Browser storage is optional. */}
  function check(){
    if(stopped)return;if(!root.isConnected){dispose();return;}
    const candidates=dueTaskAlarms(tasks()).filter(task=>!memory.has(taskAlarmKey(task)));if(!candidates.length)return;
    // A second tab may already have displayed this schedule on this device.
    try{for(const key of JSON.parse(localStorage.getItem(storageKey)||'[]'))if(typeof key==='string')memory.add(key);}catch{/* In-memory fallback. */}
    const due=candidates.filter(task=>!memory.has(taskAlarmKey(task)));if(!due.length)return;
    for(const task of due)memory.add(taskAlarmKey(task));while(memory.size>500)memory.delete(memory.values().next().value);
    try{localStorage.setItem(storageKey,JSON.stringify([...memory]));}catch{/* The reminder stays visible without storage. */}
    try{stopSound();stopSound=play(due.some(task=>task.important));}catch{/* Sound depends on browser permission and activity. */}
    notify(due.length===1?'Aufgabe fällig: '+due[0].title+(due[0].wg?' · '+due[0].wg:''):'Aufgaben fällig: '+due.slice(0,2).map(task=>task.title).join(' · ')+(due.length>2?' und '+(due.length-2)+' weitere':''),{href:(due.length===1&&taskSourcePath(due[0]))||'/#tasks'});
  }
  const timer=setInterval(check,1000);timer.unref?.();
  function dispose(){if(stopped)return;stopped=true;clearInterval(timer);stopSound();}
  disposeActive=dispose;return {check,dispose};
}

export function mountPanelTaskAlarms(root,{api,enabled,notify}){
  let tasks=[],version=0;
  const alarm=mountTaskAlarms(root,{tasks:()=>enabled()?tasks:[],notify});
  async function reload(){
    const token=++version;
    if(document.hidden||!enabled()){tasks=[];return;}
    try{
      const data=await api('mailbox/task-alarms');
      if(token===version&&enabled()){tasks=data.tasks;alarm.check();}
    }catch{ /* The next visible update retries. */ }
  }
  window.addEventListener('wg-panel-change',event=>{if(event.detail?.groups?.includes('mail'))void reload();});
  window.addEventListener('focus',reload);
  document.addEventListener('visibilitychange',reload);
  const interval=setInterval(reload,60000);interval.unref?.();
  void reload();
}
