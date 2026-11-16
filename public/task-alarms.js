const memory=new Set();let disposeActive=()=>{};
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const taskAlarmKey=task=>[task.id,task.due,task.time].join('|');
export function dueTaskAlarms(tasks,now=new Date()){
  const local=clock.format(now).replace(' ','T');
  return tasks.filter(task=>task.remind&&!task.done&&/^\d{4}-\d{2}-\d{2}$/.test(task.due??'')&&/^([01]\d|2[0-3]):[0-5]\d$/.test(task.time??'')&&task.due+'T'+task.time<=local);
}
function play(){
  const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return ()=>{};
  const context=new Audio();
  for(const [frequency,start] of [[880,0],[880,.28],[660,.56],[880,.9]]){const oscillator=context.createOscillator(),gain=context.createGain();oscillator.frequency.value=frequency;gain.gain.setValueAtTime(.0001,context.currentTime+start);gain.gain.exponentialRampToValueAtTime(.2,context.currentTime+start+.02);gain.gain.exponentialRampToValueAtTime(.0001,context.currentTime+start+.22);oscillator.connect(gain).connect(context.destination);oscillator.start(context.currentTime+start);oscillator.stop(context.currentTime+start+.24);}
  const close=()=>{void context.close().catch(()=>{});};const timer=setTimeout(close,1600);return ()=>{clearTimeout(timer);close();};
}
export function mountTaskAlarms(root,{tasks,notify,synthetic=false}){
  disposeActive();if(synthetic)return {check:()=>{},dispose:()=>{}};
  const storageKey='wg-task-reminders-v1';let stopped=false,stopSound=()=>{};
  try{for(const key of JSON.parse(localStorage.getItem(storageKey)||'[]'))if(typeof key==='string'&&key.length<100)memory.add(key);}catch{/* Browser storage is optional. */}
  function check(){
    if(stopped)return;if(!root.isConnected){dispose();return;}
    // A second tab may already have displayed this schedule on this device.
    try{for(const key of JSON.parse(localStorage.getItem(storageKey)||'[]'))if(typeof key==='string')memory.add(key);}catch{/* In-memory fallback. */}
    const due=dueTaskAlarms(tasks()).filter(task=>!memory.has(taskAlarmKey(task)));if(!due.length)return;
    for(const task of due)memory.add(taskAlarmKey(task));while(memory.size>500)memory.delete(memory.values().next().value);
    try{localStorage.setItem(storageKey,JSON.stringify([...memory]));}catch{/* The reminder stays visible without storage. */}
    try{stopSound();stopSound=play();}catch{/* Sound depends on browser permission and activity. */}
    notify('Eine Aufgabe ist fällig. Öffne Aufgaben, um sie zu prüfen.');
  }
  const timer=setInterval(check,30000);timer.unref?.();
  function dispose(){if(stopped)return;stopped=true;clearInterval(timer);stopSound();}
  disposeActive=dispose;return {check,dispose};
}
