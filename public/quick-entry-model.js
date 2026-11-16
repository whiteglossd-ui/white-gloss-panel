// Browser-only rules. No model, microphone, storage or network access.
const ZONE='Europe/Berlin';
const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const wallFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const requireValue=(value,message)=>{if(!value)throw Error(message);};
function validDay(day){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
  const date=new Date(day+'T12:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;
}
function relativeDay(now,days){
  const date=new Date(dayFormat.format(now)+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);
}
function wallInstants(day,time){
  const target=day+' '+time,utc=Date.parse(day+'T'+time+':00Z');
  // Future Berlin wall times use UTC+01:00 or UTC+02:00; compare both rather than guessing at DST.
  return [60,120].map(minutes=>utc-minutes*60000).filter(value=>wallFormat.format(new Date(value))===target);
}
export function parseQuickEntry(value,{now=new Date()}={}){
  const source=String(value??'').trim();requireValue(source,'Bitte eine Notiz oder Aufgabe eingeben.');requireValue(source.length<=10000,'Die Eingabe darf höchstens 10.000 Zeichen enthalten.');
  const prefix=/^(notiz|aufgabe|todo|to-do|erinnerung)\b\s*:?[\s]*/iu.exec(source);
  const kind=prefix&&!/^notiz$/i.test(prefix[1])?'task':'note',rest=prefix?source.slice(prefix[0].length).trim():source;
  const result={kind,type:/zurückrufen|anrufen|rückruf/iu.test(rest)?'call':'task',title:'',body:rest,due:'',time:'',remind:/^erinnerung$/i.test(prefix?.[1]??''),recognized:!!prefix,warnings:[]};
  if(kind==='note'){if(!prefix)result.warnings.push('Kein eindeutiger Befehl erkannt. Als Notiz prüfen oder die Art selbst wählen.');return result;}
  const dates=[...rest.matchAll(/\bam\s+(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})(?![\d.])|(?<!\p{L})(übermorgen|morgen|heute)(?!\p{L})/giu)];
  const times=[...rest.matchAll(/\bum\s+(\d{1,2})(?::(\d{2}))?(?:\s*uhr)?(?![\d:.])\b/giu)];
  const weekday=/(?<!\p{L})(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)(?!\p{L})/iu.test(rest);
  const timeRange=/\bum\s+\d{1,2}(?::\d{2})?(?:\s*uhr)?\s*(?:oder|bis|und|-)\s*(?:um\s*)?\d/iu.test(rest);
  let title=rest;
  if(dates.length===1&&!weekday){
    const token=dates[0],relative=token[2]?.toLowerCase();let day;
    if(relative)day=relativeDay(now,{heute:0,morgen:1,übermorgen:2}[relative]);
    else if(token[1].includes('.')){const [d,m,y]=token[1].split('.');day=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');}else day=token[1];
    if(validDay(day)){result.due=day;title=title.replace(token[0],' ');}else result.warnings.push('Das Datum ist ungültig. Bitte selbst auswählen.');
  }else if(dates.length>1||weekday)result.warnings.push('Die Datumsangabe ist nicht eindeutig. Bitte ein Datum auswählen.');
  if(times.length===1&&!timeRange){
    const token=times[0],time=token[1].padStart(2,'0')+':'+(token[2]??'00');
    if(/^([01]\d|2[0-3]):[0-5]\d$/.test(time)){result.time=time;title=title.replace(token[0],' ');}else result.warnings.push('Die Uhrzeit ist ungültig. Bitte selbst auswählen.');
  }else if(times.length>1||timeRange)result.warnings.push('Mehrere Uhrzeiten erkannt. Bitte eine Uhrzeit auswählen.');
  if(!result.due&&(/\b(?:am|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|nächste|naechste|woche)\b/iu.test(rest)||result.remind))result.warnings.push('Kein eindeutiges Datum erkannt. Es wurde kein Datum ergänzt.');
  if(!result.time&&(/\bum\b/iu.test(rest)||result.remind))result.warnings.push('Keine eindeutige Uhrzeit erkannt. Es wurde keine Uhrzeit ergänzt.');
  result.title=title.replace(/\s+/g,' ').trim().replace(/^[:,;\s]+|[:,;\s]+$/g,'');result.body=source;
  if(result.due&&result.time){const matches=wallInstants(result.due,result.time);if(matches.length!==1)result.warnings.push(matches.length?'Diese Uhrzeit kommt wegen der Zeitumstellung doppelt vor. Bitte eine andere Uhrzeit auswählen.':'Diese Uhrzeit existiert wegen der Zeitumstellung nicht. Bitte eine andere Uhrzeit auswählen.');}
  if(result.title.length>200)result.warnings.push('Bitte den Aufgabentitel auf höchstens 200 Zeichen kürzen. Der vollständige Text bleibt in der Notiz erhalten.');
  return result;
}
export function validateQuickEntry(input,{now=new Date()}={}){
  requireValue(['note','task'].includes(input.kind),'Bitte Notiz oder Aufgabe auswählen.');
  const body=String(input.body??'').trim();requireValue(body.length<=10000,'Die Notiz darf höchstens 10.000 Zeichen enthalten.');
  if(input.kind==='note'){requireValue(body,'Bitte einen Notiztext eingeben.');return {kind:'note',body};}
  const title=String(input.title??'').trim(),due=String(input.due??''),time=String(input.time??''),remind=input.remind===true,type=input.type??'task';
  requireValue(taskTypes.some(([id])=>id===type),'Bitte einen vorhandenen Aufgabentyp auswählen.');
  requireValue(title&&title.length<=200,'Der Titel muss zwischen 1 und 200 Zeichen enthalten.');requireValue(!due||validDay(due),'Bitte ein gültiges Datum auswählen.');requireValue(!time||/^([01]\d|2[0-3]):[0-5]\d$/.test(time),'Bitte eine gültige Uhrzeit auswählen.');
  if(remind){requireValue(due,'Für eine Erinnerung fehlt das Datum.');requireValue(time,'Für eine Erinnerung fehlt die Uhrzeit.');}
  if(due&&time){const matches=wallInstants(due,time);requireValue(matches.length,'Diese Uhrzeit existiert wegen der Zeitumstellung nicht. Bitte eine andere Uhrzeit auswählen.');requireValue(matches.length===1,'Diese Uhrzeit kommt wegen der Zeitumstellung doppelt vor. Bitte eine andere Uhrzeit auswählen.');if(remind)requireValue(matches[0]>now.getTime(),'Die Erinnerung liegt in der Vergangenheit. Bitte Datum und Uhrzeit prüfen.');}
  return {kind:'task',type,title,body,due,time,remind};
}
export const taskTypes=[['task','Aufgabe'],['call','Rückruf'],['appointment','Termin-Erinnerung'],['followup','Wiedervorlage']];
export const replyKinds=[['received','Eingang beantworten'],['details','Angaben erfragen'],['appointment','Terminwunsch erfragen'],['photos','Fotos im Kundenbereich ergänzen']];
export function replyTemplate(kind){
  const templates={
    received:'Hallo,\n\nvielen Dank für deine Nachricht. Welche Wünsche sind dir bei deinem Auto besonders wichtig? Umfang und Kosten stimmen wir vor den Arbeiten mit dir ab.',
    details:'Hallo,\n\nvielen Dank für deine Anfrage. Bitte nenne uns Fahrzeugmarke und Modell und beschreibe kurz, was gemacht werden soll. Ist ein Hol- und Bringservice gewünscht? Umfang und Kosten stimmen wir vorher mit dir ab.',
    appointment:'Hallo,\n\nwelcher Tag und welches Zeitfenster passen dir? Dein Wunschtermin ist noch nicht bestätigt. Ein verbindlicher Termin wird gesondert mit dir abgestimmt.',
    photos:'Hallo,\n\nbitte ergänze passende Fotos bei deiner Anfrage im geschützten Kundenbereich. Eine kurze Beschreibung der betroffenen Stellen hilft uns bei der Einschätzung. Umfang und Kosten stimmen wir vor den Arbeiten mit dir ab.'
  };
  requireValue(Object.hasOwn(templates,kind),'Bitte eine vorhandene Antwortvorlage auswählen.');return templates[kind];
}
export const researchServices=['Fahrzeugaufbereitung','Dellenentfernung','Smart Repair','Lackierarbeiten','Felgenreparatur','Brandlochreparatur'];
export function researchURL(service){requireValue(researchServices.includes(service),'Bitte eine der angebotenen Leistungen auswählen.');return 'https://www.google.com/search?q='+encodeURIComponent(service+' Preise');}
