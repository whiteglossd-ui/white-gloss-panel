// A narrowly recognized agreement is a reviewable hint, never a booking or a send.
import {berlinISO} from '../src/domain.mjs';

const days=['sonntag','montag','dienstag','mittwoch','donnerstag','freitag','samstag'];
const berlinDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const offerPattern=/^(?:ich (?:biete|schlage) (?:dir )?(?:vor: )?)?(?:am )?(?<day>montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|[0-9]{1,2}\.[0-9]{1,2}\.20[0-9]{2}|20[0-9]{2}-[0-9]{2}-[0-9]{2}) um (?<hour>[0-9]{1,2})(?::(?<minute>[0-9]{2}))? uhr in (?<place>horb(?: am neckar)?|loßburg|lossburg)[.!?]?(?: passt das\?)?$/i;
const yesPattern=/^(?:ja[, ]+)?(?:das passt(?: mir)?|passt(?: mir)?|einverstanden|termin bestätigt|ja(?:,? gerne)?)[.!]?$/i;
const tidy=body=>String(body??'').trim().replace(/\s+/g,' ');

function offerDate(day,sentAt){
  if(days.includes(day)){
    const base=Date.parse(berlinDay.format(new Date(sentAt))+'T00:00:00Z');
    const diff=(days.indexOf(day)-new Date(base).getUTCDay()+7)%7;
    return new Date(base+diff*86_400_000).toISOString().slice(0,10);
  }
  if(day.includes('-'))return day;
  const [d,m,y]=day.split('.');return y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
}

export function whatsappAppointmentHint(messages,now=Date.now()){
  const relevant=messages.filter(m=>m.messageType!=='reaction'&&!(m.messageType==='image'&&!tidy(m.body)));
  const [offer,reply]=relevant.slice(-2);
  if(!offer||!reply||offer.direction!=='outgoing'||offer.sendState!=='accepted'||
    ['failed','undeliverable'].includes(offer.deliveryStatus)||offer.messageType!=='text'||
    reply.direction!=='incoming'||!reply.inboxIncoming||reply.messageType!=='text'||!yesPattern.test(tidy(reply.body)))return null;
  const sent=Date.parse(offer.sentAt),answered=Date.parse(reply.sentAt);
  if(!Number.isFinite(sent)||!Number.isFinite(answered)||answered<=sent||answered>now||answered-sent>72*3600_000)return null;
  const raw=tidy(offer.body),match=raw.length<=300&&offerPattern.exec(raw);
  if(!match)return null;
  const {day,hour,minute='00',place}=match.groups;
  const date=offerDate(day.toLowerCase(),sent),time=hour.padStart(2,'0')+':'+minute;
  let start;try{start=berlinISO(date+'T'+time);}catch{return null;}
  if(Date.parse(start)<=now)return null;
  return {date,time,start,location:place.toLowerCase().startsWith('horb')?'Horb am Neckar':'Loßburg',
    offerMessageId:offer.id,replyMessageId:reply.id};
}
