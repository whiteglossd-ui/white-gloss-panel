import {importWebsite,settings} from '../src/worker.mjs';
import {remindDueTasks,syncMailbox} from './mailbox.mjs';

export const CHANNEL_INTERVAL=15000;
const observations=new WeakMap();
export const channelObservations=env=>observations.get(env)??new Map();

export function startChannelSync(env){
  const active=new Set(),results=new Map();
  observations.set(env,results);
  let stopped=false,alarmMinute=-1;
  async function run(key,work){
    if(stopped||active.has(key)||(results.get(key)?.next??0)>Date.now())return;
    active.add(key);
    try{
      await work();
      results.set(key,{ok:true,at:new Date().toISOString()});
    }catch{
      const delay=Math.min((results.get(key)?.delay??CHANNEL_INTERVAL)*2,120000);
      results.set(key,{ok:false,at:new Date().toISOString(),next:Date.now()+delay,delay});
    }finally{active.delete(key);}
  }
  async function tick(){
    await Promise.all([
      run('task-alarms',async()=>{
        const minute=Math.floor(Date.now()/60000);
        if(minute!==alarmMinute){await remindDueTasks(env);alarmMinute=minute;}
      }),
      run('website-input',async()=>{
        const s=await settings(env);
        if(s.hubVerified&&s.numberAudit&&s.autoImportApproved)await run('website',()=>importWebsite(env,{recentOnly:true}));
      }),
      run('mailboxes',async()=>{
        const {results:accounts}=await env.DB.prepare('SELECT id FROM mailbox_accounts WHERE sync_approved=1 AND imap_verified_at IS NOT NULL ORDER BY id').all();
        for(const {id} of accounts)await run('imap-'+id,()=>syncMailbox(env,{accountId:id,automatic:true,recentOnly:true}));
      })
    ]);
  }
  const timer=setInterval(tick,CHANNEL_INTERVAL);
  timer.unref();
  void tick();
  return ()=>{stopped=true;clearInterval(timer);};
}
