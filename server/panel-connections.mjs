import {settings,checkProvider} from '../src/worker.mjs';
import {checkMailbox} from './mailbox.mjs';
import {disconnectedGoogleMailbox} from './mailbox-oauth.mjs';
import {checkAssistant} from './assistant.mjs';
import {checkWhatsApp} from './whatsapp.mjs';
import {calendarAccessToken} from './calendar-oauth.mjs';
import {channelObservations} from './channel-sync.mjs';
import {qontoWriteStatus} from './qonto.mjs';

const running=new WeakMap(),lastProbe=new WeakMap();
export async function panelConnections(env,{live=false,voiceCheck=null}={}){
  if(live&&running.has(env))return running.get(env);
  const job=inspect(env,live,voiceCheck);
  if(!live)return job;
  running.set(env,job);
  try{return await job;}finally{running.delete(env);}
}

async function inspect(env,live,voiceCheck){
  const [s,accounts,wa,assistant,voice,hermes,chat]=await Promise.all([
    settings(env),env.DB.prepare(`SELECT a.id,a.password,a.updated_at,a.imap_verified_at,a.smtp_verified_at,a.last_sync_error,h.account_id AS gmail_history
      FROM mailbox_accounts a LEFT JOIN mailbox_gmail_history h ON h.account_id=a.id ORDER BY a.id`).all(),
    env.DB.prepare('SELECT last_received_at,updated_at,verified_at,last_error,length(access_token)>0 AS configured FROM whatsapp_settings WHERE id=1').first(),
    env.DB.prepare('SELECT updated_at,verified_at,last_error,length(api_key)>0 AS configured FROM assistant_settings WHERE id=1').first(),
    env.DB.prepare('SELECT updated_at,verified_at,last_error,length(api_key)>0 AS configured FROM ki_voice_settings WHERE id=1').first(),
    env.DB.prepare("SELECT MAX(created_at) AS at FROM agent_requests WHERE state='completed'").first().catch(()=>null),
    env.DB.prepare('SELECT 1 FROM chat_messages LIMIT 1').first().then(()=>true,()=>false)
  ]);
  const rows=[],jobs=[];
  if(!lastProbe.has(env))lastProbe.set(env,new Map());
  const history=lastProbe.get(env);
  function add(label,section,configured,verified,error,probe,at=null,version=null){
    const row={label,section,state:!configured?'missing':error?'error':verified?'previous':'unchecked',at};
    rows.push(row);
    const previous=history.get(label);
    if(!live&&previous&&configured&&previous.version===version&&previous.at>= (Date.parse(at??'')||0)&&Date.now()-previous.at<20*60000){
      row.state=previous.state;row.at=new Date(previous.at).toISOString();
    }
    if(live&&configured&&probe)jobs.push(async()=>{
      try{await probe();row.state='ok';}catch{row.state='error';}
      row.at=new Date().toISOString();history.set(label,{at:Date.now(),state:row.state,version});
    });
    return row;
  }
  for(const [kind,label,section,key,verified] of [
    ['website','Website','website','hubKey','hubVerified'],['email','Resend','email','resendKey','emailVerified'],
    ['calendar','Kalender','kalender','calendarToken','calendarVerified'],['qonto','Qonto','qonto','qontoKey','qontoVerified']
  ]){
    const recent=kind==='website'?channelObservations(env).get('website'):null;
    const configured=kind==='calendar'&&s.calendarOAuth?Boolean(s.calendarRefreshToken):Boolean(s[key]);
    const revision=kind==='calendar'&&s.calendarOAuth?[s.calendarAccount,s.calendarId,s.calendarCheckedAt,s.calendarProvider]:[s[key],s.sender,s.qontoLogin];
    const row=add(label,section,configured,!!s[verified],recent? !recent.ok:!!s[kind+'Error'],async()=>{
      const token=kind==='calendar'&&s.calendarOAuth?await calendarAccessToken(env,Date.now(),{diagnostic:true}):null;
      await checkProvider(env,kind,{diagnostic:true,token});
    },recent?.at??s[kind+'CheckedAt']??null,JSON.stringify(revision));
    if(recent?.ok&&Date.now()-Date.parse(recent.at)<60000)row.state='ok';
  }
  if(!accounts.results.length)add('Postfach','postfach',false);
  for(const account of accounts.results){
    const configured=!disconnectedGoogleMailbox(account);
    for(const kind of ['imap','smtp']){
      const observation=kind==='imap'?channelObservations(env).get('imap-'+account.id):null;
      const seen=observation&&Date.parse(observation.at)>=Date.parse(account.updated_at)?observation:null;
      const label=(kind==='imap'&&account.gmail_history?'Gmail':kind.toUpperCase())+(accounts.results.length>1?' · Postfach '+account.id:'');
      const row=add(label,'postfach',configured,!!account[kind+'_verified_at'],kind==='imap'&&(seen?!seen.ok:!!account.last_sync_error),()=>checkMailbox(env,kind,account.id,{diagnostic:true}),seen?.at??account[kind+'_verified_at'],account.updated_at);
      if(configured&&seen?.ok&&Date.now()-Date.parse(seen.at)<60000)row.state='ok';
    }
  }
  add('WhatsApp','whatsapp',wa?.configured,wa?.verified_at,wa?.last_error,()=>checkWhatsApp(env,{diagnostic:true}),wa?.verified_at,wa?.updated_at);
  if(wa?.configured)add('WhatsApp-Eingang','whatsapp',true,wa.last_received_at,false,null,wa.last_received_at);
  add('KI','ki',assistant?.configured,assistant?.verified_at,assistant?.last_error,()=>checkAssistant(env,{diagnostic:true}),assistant?.verified_at,assistant?.updated_at);
  add('Sprache','sprache',voice?.configured,voice?.verified_at,voice?.last_error,voiceCheck,voice?.verified_at,voice?.updated_at);
  add('Hermes','hermes',env.PANEL_AGENT_ENABLED==='true'&&!!env.HERMES_AGENT_API_KEY,!!hermes?.at,false,null,hermes?.at?new Date(hermes.at).toISOString():null);
  rows.push({label:'Nachrichten',section:null,state:chat?'ok':'unchecked',at:new Date().toISOString()});
  rows.push(...await qontoWriteStatus(env).catch(()=>[]));
  // Begrenzte gleichzeitige Verbindungen, auch bei mehreren Postfächern.
  async function next(){for(let job;(job=jobs.shift());)await job();}
  await Promise.all([next(),next(),next()]);
  const names=state=>rows.filter(row=>row.state===state).map(row=>row.label).join(', ');
  const issues=names('error'),missing=names('missing'),unchecked=names('unchecked');
  const reply=[issues?'Bitte prüfe '+issues+'.':'Ich sehe bei den geprüften Verbindungen keinen Fehler.',
    missing?'Noch nicht eingerichtet: '+missing+'.':'',unchecked?'Ohne aktuellen Nachweis: '+unchecked+'.':''].filter(Boolean).join(' ');
  return {rows,reply};
}
