// Ein Speicher für alle Zähler. Startseite „Heute“, Glocke, untere Leiste, Postfach-Abzeichen und
// Browser-Tab-Titel lesen ausschließlich hieraus. Die Zahlen kommen vom Server (/api/panel/counts).
// Solange nichts geladen ist, steht „…“, nie „0“. Scheitert das Laden, steht „—“ und der Fehler bleibt sichtbar.
export const COUNT_GROUPS=Object.freeze([
  {id:'orders',label:'Aufträge',view:'overview'},
  {id:'mail',label:'E-Mails',view:'mailbox'},
  {id:'chat',label:'Kundenchat',view:'inbox'},
  {id:'whatsapp',label:'WhatsApp',view:'inbox'},
  {id:'payments',label:'Zahlungen',view:'finance-invoices'},
  {id:'planner',label:'Termine und Aufgaben',view:'calendar'}
]);
const LOADING='…',UNKNOWN='—';
// Zusammengesetzte Zähler: „messages“ = Kundenchat und WhatsApp, „post“ = alles im Postfach.
export const combinedCount=(values,key)=>key==='messages'?values.chat+values.whatsapp:key==='post'?values.mail+values.chat+values.whatsapp:key==='mailUnread'?values.mailUnread??values.mail:values[key];
const number=value=>Number.isSafeInteger(value)&&value>=0?value:null;

export function createPanelCounts({api,getArea=()=>false}){
  let status='loading',values=null,readAt=0,failure='',area=getArea(),token=0,inflight=null,again=false;
  const listeners=new Set();
  const notify=()=>{for(const listener of listeners)listener();};
  const snapshot=()=>({status,values,readAt,error:failure});
  // Genau eine Anfrage läuft. Kommt währenddessen eine Änderung, folgt danach eine weitere.
  async function load(){
    const current=++token,requestedArea=getArea();
    try{
      const result=await api('panel/counts'+(requestedArea?'?test=true':''));
      if(current!==token||requestedArea!==getArea())return;
      const next={};
      for(const {id} of COUNT_GROUPS){const value=number(result?.[id]);if(value===null)throw Error('Zähler „'+id+'“ fehlt in der Antwort.');next[id]=value;}
      const mailUnread=number(result?.mailUnread);
      values={...next,mailUnread:mailUnread===null?next.mail:mailUnread,total:COUNT_GROUPS.reduce((sum,{id})=>sum+next[id],0)};
      readAt=number(result?.readAt)??0;status='ready';failure='';
    }catch(error){
      if(current!==token||requestedArea!==getArea())return;
      status='error';failure=String(error?.message||'Zähler konnten nicht geladen werden.');
    }
    notify();
  }
  function refresh(){
    if(getArea()!==area){area=getArea();values=null;status='loading';notify();}
    if(inflight){again=true;return inflight;}
    inflight=(async()=>{
      do{again=false;await load();}while(again);
    })().finally(()=>{inflight=null;});
    return inflight;
  }
  return {
    get:snapshot,
    refresh,
    subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener);},
    // Ein Wert als Text: „…“ beim Laden, „—“ bei Fehler ohne Daten, sonst die Zahl.
    text(key){
      if(status==='loading'&&!values)return LOADING;
      if(!values)return UNKNOWN;
      return String(combinedCount(values,key));
    },
    // Für Abzeichen: sichtbar beim Laden und bei Fehler, bei geladenen Zahlen nur wenn größer als 0.
    visible(key){
      if(!values)return true;
      return combinedCount(values,key)>0;
    },
    async markRead(){
      const result=await api('panel/notifications-read',{});
      readAt=number(result?.readAt)??Date.now();notify();return readAt;
    }
  };
}
