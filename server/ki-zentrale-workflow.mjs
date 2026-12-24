// Fertige n8n-Datei zum Importieren. Sie enthält kein Geheimnis: Lars legt in n8n ein einziges Zugangsdatum an („White-Gloss Panel“).
// Ein Eingang prüft Signatur und Zeit, danach gibt es je Ereignis einen eigenen Weg. n8n gibt dem Panel nur Aufgaben zurück.
import {randomUUID} from 'node:crypto';

export const N8N_ZUGANG='White-Gloss Panel';
export const N8N_PFAD='white-gloss-panel';
const FENSTER=5*60_000;

const pruefen=`// Prüft Aufbau und Zeit. Die Signatur prüft der nächste Schritt.
const { body = {}, headers = {} } = $input.first().json;
const ok = body.v === 1 && ['id', 'art', 'daten'].every((k) => typeof body[k] === 'string') && Number.isInteger(body.zeit);
const frisch = ok && Math.abs(Date.now() - body.zeit) <= ${FENSTER};
return [{ json: {
  brief: ok ? body : {},
  frisch,
  signatur: String(headers['x-wg-signatur'] || ''),
  text: ok ? ['panel', body.id, body.zeit, body.art, body.daten].join('.') : 'ungueltig',
} }];`;
const aufgabe=(name,daten)=>`// Legt nur die Aufgabe für das Panel fest. Gesendet oder geändert wird hier nichts.
const brief = $('Prüfen').first().json.brief;
const d = JSON.parse(brief.daten);
return [{ json: { ereignis: brief.id, aufgabe: '${name}', daten: ${daten} } }];`;
const rueckbrief=`// Rückmeldung an das Panel, wird im nächsten Schritt unterschrieben.
const { ereignis, aufgabe, daten } = $input.first().json;
const brief = { v: 1, id: ereignis + ':' + aufgabe, zeit: Date.now(), art: aufgabe, daten: JSON.stringify(daten) };
return [{ json: { brief, text: ['n8n', brief.id, brief.zeit, brief.art, brief.daten].join('.') } }];`;
const fehler=`// Meldet einen Fehler in diesem Ablauf an das Panel.
const e = $input.first().json;
const nr = String((e.execution && e.execution.id) || Date.now());
const schritt = String((e.execution && e.execution.lastNodeExecuted) || 'unbekannt').slice(0, 60);
return [{ json: { ereignis: 'fehler-' + nr, aufgabe: 'fehler_melden', daten: { schritt } } }];`;
const warte=`// Einen Tag vor dem Termin, frühestens sofort.
const d = JSON.parse($('Prüfen').first().json.brief.daten);
const ziel = Math.max(Date.now() + 5000, Date.parse(d.start) - 24 * 3600 * 1000);
return [{ json: { bis: new Date(ziel).toISOString() } }];`;

/** Reihenfolge der Wege im Workflow: Ereignis, Name in n8n, Aufgabe für das Panel. */
const WEGE=[
  ['verbindungstest','Verbindungstest','verbindungstest','{ ereignis: brief.id }'],
  ['anfrage.neu','Neue Anfrage','anfrage_zusammenfassen','{ auftrag: d.auftrag }'],
  ['fahrzeug.pruefen','Fahrzeug prüfen','lars_melden','{ auftrag: d.auftrag }'],
  ['auftrag.termin','Termin','checkliste_vorbereiten','{ auftrag: d.auftrag }'],
  ['auftrag.fertig','Auftrag fertig','nachsorge_entwerfen','{ auftrag: d.auftrag }'],
  ['woche.bericht','Wochenbericht','wochenbericht_erstellen','{}'],
  ['alarm.fehler','Fehleralarm','lars_melden','{ technik: true }']
];

/** @param {string} origin Adresse des Panels */
export function n8nWorkflow(origin){
  const nodes=[],connections={};
  const node=(name,type,typeVersion,position,parameters,rest={})=>{nodes.push({id:randomUUID(),name,type:'n8n-nodes-base.'+type,typeVersion,position,parameters,...rest});return name;};
  const verbinde=(von,nach,ausgang=0)=>{const main=(connections[von]??={main:[]}).main;while(main.length<=ausgang)main.push([]);main[ausgang].push({node:nach,type:'main',index:0});};
  const code=(name,position,jsCode)=>node(name,'code',2,position,{jsCode});
  const zugang={credentials:{crypto:{id:null,name:N8N_ZUGANG}}};
  const hmac=(name,position,feld)=>node(name,'crypto',2,position,{action:'hmac',type:'SHA256',value:'={{ $json.text }}',dataPropertyName:feld,encoding:'hex'},zugang);
  const antwort=(name,position,status,body)=>node(name,'respondToWebhook',1.4,position,{respondWith:'json',responseBody:body,options:{responseCode:status}});

  node('Anleitung','stickyNote',1,[-1040,-420],{width:560,height:300,content:'## White-Gloss Automatik\n1. Beim Schritt „Signatur berechnen“ das Zugangsdatum **'+N8N_ZUGANG+'** (Typ: Crypto) mit dem Geheimnis aus dem Panel anlegen.\n2. Bei „Rückmeldung unterschreiben“ dasselbe Zugangsdatum wählen.\n3. Workflow veröffentlichen, beim Schritt „Eingang vom Panel“ die **Production URL** kopieren und im Panel einfügen.\n\nn8n bekommt keine Namen, Telefonnummern oder E-Mail-Adressen. Entwürfe und Hinweise entstehen im Panel. Gesendet wird nichts.'});
  node('Eingang vom Panel','webhook',2.1,[-1040,0],{httpMethod:'POST',path:N8N_PFAD,responseMode:'responseNode',options:{}},{webhookId:randomUUID()});
  code('Prüfen',[-820,0],pruefen);hmac('Signatur berechnen',[-600,0],'erwartet');
  node('Echt und frisch?','if',2.2,[-380,0],{conditions:{options:{caseSensitive:true,leftValue:'',typeValidation:'strict',version:2},combinator:'and',conditions:[
    {id:randomUUID(),leftValue:'={{ $json.erwartet === $json.signatur && $json.frisch === true }}',rightValue:'',operator:{type:'boolean',operation:'true',singleValue:true}}]},options:{}});
  antwort('Angenommen',[-160,-100],200,'={{ JSON.stringify({ ok: true, id: $json.brief.id }) }}');
  antwort('Abgelehnt',[-160,120],401,'={{ JSON.stringify({ ok: false }) }}');
  node('Ereignis','switch',3.2,[60,-100],{rules:{values:WEGE.map(([art,name])=>({conditions:{options:{caseSensitive:true,leftValue:'',typeValidation:'strict',version:2},combinator:'and',conditions:[{id:randomUUID(),leftValue:"={{ $('Prüfen').first().json.brief.art }}",rightValue:art,operator:{type:'string',operation:'equals'}}]},renameOutput:true,outputKey:name}))},options:{}});
  verbinde('Eingang vom Panel','Prüfen');verbinde('Prüfen','Signatur berechnen');verbinde('Signatur berechnen','Echt und frisch?');verbinde('Echt und frisch?','Angenommen',0);verbinde('Echt und frisch?','Abgelehnt',1);verbinde('Angenommen','Ereignis');
  code('Rückmeldung',[940,-100],rueckbrief);hmac('Rückmeldung unterschreiben',[1160,-100],'signatur');
  WEGE.forEach(([art,name,ziel,daten],i)=>{
    const y=-700+i*200,schritt=code('Aufgabe: '+name,[720,y],aufgabe(ziel,daten));
    if(art==='auftrag.termin'){
      code('Tag vor dem Termin',[280,y],warte);node('Bis dahin warten','wait',1.1,[500,y],{resume:'specificTime',dateTime:'={{ $json.bis }}',options:{}},{webhookId:randomUUID()});
      verbinde('Ereignis','Tag vor dem Termin',i);verbinde('Tag vor dem Termin','Bis dahin warten');verbinde('Bis dahin warten',schritt);
    }else if(art==='auftrag.fertig'){
      node('3 Tage warten','wait',1.1,[500,y],{amount:3,unit:'days'},{webhookId:randomUUID()});
      verbinde('Ereignis','3 Tage warten',i);verbinde('3 Tage warten',schritt);
    }else verbinde('Ereignis',schritt,i);
    verbinde(schritt,'Rückmeldung');
  });
  node('An das Panel','httpRequest',4.2,[1380,-100],{method:'POST',url:origin+'/api/n8n/eingang',sendHeaders:true,headerParameters:{parameters:[{name:'x-wg-signatur',value:'={{ $json.signatur }}'}]},sendBody:true,specifyBody:'json',jsonBody:'={{ JSON.stringify($json.brief) }}',options:{timeout:20000}},{retryOnFail:true,maxTries:3,waitBetweenTries:5000});
  verbinde('Rückmeldung','Rückmeldung unterschreiben');verbinde('Rückmeldung unterschreiben','An das Panel');
  node('Fehler im Ablauf','errorTrigger',1,[500,780],{});code('Aufgabe: Fehler melden',[720,780],fehler);
  verbinde('Fehler im Ablauf','Aufgabe: Fehler melden');verbinde('Aufgabe: Fehler melden','Rückmeldung');
  return {name:'White-Gloss Automatik',nodes,connections,pinData:{},settings:{executionOrder:'v1',timezone:'Europe/Berlin',saveDataSuccessExecution:'none',saveManualExecutions:false},active:false,meta:{templateCredsSetupCompleted:false},tags:[]};
}
