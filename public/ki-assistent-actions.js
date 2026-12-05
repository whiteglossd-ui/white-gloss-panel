const days=['sonntag','montag','dienstag','mittwoch','donnerstag','freitag','samstag'];
const berlinDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
const weekday=/(?<!\p{L})(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag)(?!\p{L})/giu;

function explicitWeekday(value,now){
  // Nur eine ausdrücklich mit „für/am“ genannte Woche ohne konkurrierende Daten auflösen.
  const matches=[...value.matchAll(weekday)];
  if(matches.length!==1||/\b(?:heute|morgen|übermorgen|woche|nächsten?|kommenden?)\b|\d{1,2}\.\d{1,2}\.|\d{4}-\d{2}-\d{2}/iu.test(value))return value;
  const match=/\b(?:für|am)\s+(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag)\b/iu.exec(value);
  if(!match)return value;
  const date=new Date(berlinDay.format(now)+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+(days.indexOf(match[1].toLowerCase())-date.getUTCDay()+7)%7);
  return value.replace(match[0],'am '+date.toISOString().slice(0,10));
}
export function localKiAction(value,{now=new Date()}={}){
  const command=String(value??'').trim();
  if(/^(?:bitte\s+)?(?:(?:prüf(?:e)?|check(?:e)?|teste|kontrolliere|zeig(?:e)?)(?:\s+mir)?\s+(?:alle\s+|die\s+|meine\s+)*(?:verbindungen|anbindungen)|(?:ist|ob)\s+(?:das\s+)?pan+el\s+mit\s+allem\s+verbunden)\s*[?.!]?$/iu.test(command))return {kind:'connections'};
  if(/^(?:bitte\s+)?(?:prüf(?:e)?|ordne|sortiere|klassifiziere|unterscheide)\s+(?:die\s+|meine\s+|neue[n]?\s+|alle\s+)*(?:dokumente|belege)(?:\s+(?:zu|ein|und zuordnen))?[.!]?$/iu.test(command))return {kind:'documents'};
  if(/^(?:briefing|tagesüberblick|was (?:steht (?:heute )?an|ist offen)|(?:erkenne|finde|zeige) (?:mir )?(?:die )?fehler)[?.!]?$/iu.test(command))return {kind:'briefing'};
  if(/^(?:wie (?:steht|ist)|was ist|welchen status hat|nächster schritt|status)\b/iu.test(command)&&/(?:\bWG-\d+\b|(?:dies|diesem|aktuellen|geöffneten) (?:auftrag|vorgang))/iu.test(command))return {kind:'order_status'};
  const callback=/^(?:bitte\s+)?erinner(?:e)?\s+mich\s+(.+)$/iu.exec(command);
  if(callback&&/rückruf|zurück(?:zu)?rufen|anzurufen/iu.test(callback[1])){
    const hours=['null','eins','zwei','drei','vier','fünf','sechs','sieben','acht','neun','zehn','elf','zwölf','dreizehn','vierzehn','fünfzehn','sechzehn','siebzehn','achtzehn','neunzehn','zwanzig','einundzwanzig','zweiundzwanzig','dreiundzwanzig'];
    const when=callback[1].replace(/\bum (\p{L}+)(?=\s|[.!?]|$)/iu,(all,h)=>hours.includes(h.toLowerCase())?'um '+hours.indexOf(h.toLowerCase()):all)
      .replace(/(?:an (?:den|einen|meinen) )?rückruf|(?:daran[, ]*)?(?:zurückzurufen|anzurufen)/giu,'').replace(/[.!?]$/u,'').trim();
    return {kind:'task',command:'Erinnerung: Rückruf '+explicitWeekday(when,now)};
  }
  const task=/^(aufgabe|todo|to-do|erinnerung)\b\s*:?\s*/iu.exec(command);
  if(task)return {kind:'task',command:task[1]+': '+explicitWeekday(command.slice(task[0].length),now)};
  const natural=/^(?:bitte\s+)?(?:trag(?:e)?(?:\s+mir)?|erstell(?:e)?(?:\s+mir)?|leg(?:e)?(?:\s+mir)?)\s+((?:für\s+\p{L}+\s+)?)(?:eine?\s+)?aufgabe(?:\s+ein|\s+an)?(?=\s|:|$)\s*:?\s*(.*)$/iu.exec(command);
  if(natural)return {kind:'task',command:'Aufgabe: '+explicitWeekday((natural[1]+natural[2]).trim(),now)};
  const offer=/^(?:bitte\s+)?(?:mach(?:e)?\s+aus\s+der\s+anfrage\s+einen\s+|(?:erstell(?:e)?|bereit(e)?)(?:\s+mir)?\s+(?:einen\s+)?)?angebotsentwurf(?:\s+(?:für|zu)\s+(.+)|\s*:\s*(.+))?\s*\.?$/iu.exec(command);
  if(offer)return {kind:'offer',query:(offer[2]??offer[3]??'').trim().replace(/\.$/,'')};
  return null;
}

// Nur ein ausdrücklicher Einzelversand mit Kanal, identischem Namen und abgetrenntem Nachrichtentext.
export function directSend(command,action,candidate){
  const match=/^(?:bitte\s+)?(?:sende|schick(?:e)?|versende)\s+(?:jetzt\s+)?(?:eine?\s+)?(e-?mail|whatsapp|portalnachricht)\s+an\s+([^:\n]+):\s*(\S[\s\S]*)$/iu.exec(command.trim());
  if(!match||!candidate||/\b(?:anhang|anhänge|anhängen|foto|dokument)\b/iu.test(command))return false;
  const channel=/mail/i.test(match[1])?'email':/whatsapp/i.test(match[1])?'whatsapp':'portal_chat';
  const norm=s=>String(s??'').trim().normalize('NFC').replace(/\s+/g,' ').toLocaleLowerCase('de');
  return action===channel&&[candidate.name,channel==='email'?candidate.channels.email?.address:null].some(value=>value&&norm(value)===norm(match[2]));
}
