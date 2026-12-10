import {createNativeApprovals} from './native-approval.mjs';
import {runMiraTool} from './tool-registry.mjs';
import {sessionIdentity,digest,sessionHash} from '../auth.mjs';
import {assistantCredentials} from '../assistant.mjs';
import {liveProvider,liveTurns,audioInput,supportsLive} from '../ki-live-protocol.mjs';

const path='/api/ki-assistent/live';
const enabled=row=>Boolean(row?.data_approved===1&&row.verified_at&&supportsLive(row.provider));
export async function voiceAccess(env,incoming){
  if(incoming.url!==path||incoming.method!=='GET')return {status:404};
  if(incoming.headers.origin!==env.PANEL_ORIGIN)return {status:403};
  const request=new Request(env.PANEL_ORIGIN+path,{headers:{cookie:incoming.headers.cookie||''}});
  const user=await sessionIdentity(env,request,Date.now(),false);
  if(!user)return {status:401};
  if(digest(user)!==env.OWNER_EMAIL_SHA256)return {status:403};
  const allowed=async()=>await env.DB.prepare('SELECT provider,verified_at,data_approved,updated_at FROM assistant_settings WHERE id=1').first();
  const row=await allowed();
  if(!enabled(row))return {status:409};
  const {config,row:credentials}=await assistantCredentials(env);
  if(!enabled(credentials)||credentials.updated_at!==row.updated_at||credentials.provider!==row.provider)return {status:409};
  return {status:200,config,session:sessionHash(request),async valid(){
    if(await sessionIdentity(env,request,Date.now(),false)!==user)return false;
    const current=await allowed();
    return enabled(current)&&current.provider===row.provider&&current.updated_at===row.updated_at;
  }};
}

export function relayVoice(client,upstream,provider,setup,valid,lookup=null,approvalAccess=null){
  const acknowledged=new Set();
  let context={orderId:'',synthetic:false,panelSpeech:false};
  let closed=false,ready=false,checking=false,deadline,expiry,authorization;
  const close=()=>{
    if(closed)return;
    closed=true;clearTimeout(deadline);clearTimeout(expiry);clearInterval(authorization);turns.close();native?.close();
    if(upstream.readyState<2)upstream.terminate();
    if(client.readyState<2)client.close(1000);
  };
  const send=(socket,data)=>{
    if(closed||socket.readyState!==1)return;
    if(socket.bufferedAmount>1024*1024){close();return;}
    socket.send(data);
  };
  const native=approvalAccess?createNativeApprovals(approvalAccess.env,{session:approvalAccess.session,valid,notify:event=>send(client,JSON.stringify(event))}):null;
  const turns=liveTurns(provider,{
    control(event){
      if(event.type==='ready'){if(ready)return;ready=true;clearTimeout(deadline);}
      send(client,JSON.stringify(event));
      if(event.type==='command')close();
    },
    audio:pcm=>send(client,pcm),fail:close,
    lookup:lookup?async input=>{if(!await valid())throw Error('Sitzung abgelaufen.');return lookup(input,{...context});}:null,
    native:native?{
      propose:text=>native.propose(text,{...context}),transcript:text=>native.transcript(text,{...context}),
      presented:()=>native.presented(),hasPending:()=>native.hasPending()
    }:null,
    sendProvider:event=>send(upstream,JSON.stringify(event))
  });
  deadline=setTimeout(close,10000);
  expiry=setTimeout(close,15*60000);
  authorization=setInterval(async()=>{
    if(checking)return;
    checking=true;
    try{if(!await valid())close();}catch{close();}finally{checking=false;}
  },15000);
  upstream.on('open',()=>send(upstream,JSON.stringify(setup)));
  upstream.on('message',raw=>{
    if(closed)return;
    try{turns.event(JSON.parse(raw.toString()));}catch{close();}
  });
  let allowance=96000,last=Date.now();
  client.on('message',(pcm,binary)=>{
    if(closed)return;
    const now=Date.now();
    allowance=Math.min(96000,allowance+(now-last)*50)-pcm.length;last=now;
    if(!ready||allowance<0||!pcm.length){close();return;}
    if(!binary){
      if(pcm.length>300){close();return;}
      try{
        const message=JSON.parse(pcm.toString());
        if(message?.type==='context'&&lookup){
          if(!Object.keys(message).every(key=>['type','orderId','synthetic','panelSpeech','page'].includes(key))||typeof message.synthetic!=='boolean'||typeof message.orderId!=='string'||
            (message.page!==undefined&&(!message.page||typeof message.page!=='object'||!['route','entityType','entityId'].every(k=>typeof message.page[k]==='string'&&message.page[k].length<=80)||Object.keys(message.page).length!==3))||
            (message.panelSpeech!==undefined&&typeof message.panelSpeech!=='boolean')||
            message.orderId&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(message.orderId)){close();return;}
          if(JSON.stringify(context.page)!==JSON.stringify(message.page)||context.orderId!==message.orderId||context.synthetic!==message.synthetic||context.panelSpeech!==(message.panelSpeech===true))native?.contextChanged();
          context={...(message.page?{page:message.page}:{}),orderId:message.orderId,synthetic:message.synthetic,panelSpeech:message.panelSpeech===true};
        }else if(message?.type==='approval-click'&&native){
          if(Object.keys(message).length!==2||typeof message.id!=='string'){close();return;}
          void native.click(message.id,{...context}).then(result=>{
            if(result){send(client,JSON.stringify({type:'approval-result',text:result.reply}));turns.panelSpeech(result.reply);}
          }).catch(close);
        }else if(message?.type==='arm-approval'&&native){
          if(Object.keys(message).length!==2||typeof message.id!=='string'||!/^[a-f0-9-]{36}$/.test(message.id))return;
          void native.arm(message.id,{...context}).then(result=>{
            if(result){send(client,JSON.stringify({type:'approval-result',text:result.reply}));turns.panelSpeech(result.reply);}
          }).catch(close);
        }else if(message?.type==='read-confirmation'&&approvalAccess){
          if(Object.keys(message).length!==2||typeof message.id!=='string'||!/^[a-f0-9-]{36}$/.test(message.id)||acknowledged.size>=50)return;
          if(acknowledged.has(message.id))return;
          const scope=context.synthetic;
          void (async()=>{
            if(!await valid())return;
            const row=await approvalAccess.env.DB.prepare(`SELECT tool FROM mira_approvals WHERE id=? AND session_hash=? AND synthetic=? AND state='done'`)
              .bind(message.id,approvalAccess.session,Number(scope)).first();
            if(!row||closed||context.synthetic!==scope||acknowledged.has(message.id))return;
            acknowledged.add(message.id);
            turns.panelSpeech(['mail.send','whatsapp.send','customer.notice.send'].includes(row.tool)?
              'Die Nachricht wurde dem Versanddienst übergeben.':'Die freigegebene Aktion wurde ausgeführt.');
          })().catch(close);
        }else turns.played(message);
      }catch{close();}
      return;
    }
    if(pcm.length%2||pcm.length>12288){close();return;}
    send(upstream,JSON.stringify(audioInput(provider,pcm)));
  });
  for(const socket of [upstream,client]){socket.on('error',close);socket.on('close',close);}
  return close;
}

export async function attachLiveVoice(server,env){
  const {WebSocketServer,WebSocket}=await import(new URL('../../dist/runtime/live.mjs',import.meta.url).href);
  const sockets=new WebSocketServer({noServer:true,maxPayload:12288,perMessageDeflate:false});
  const relays=new Set();let stopping=false;
  async function upgrade(req,socket,head){
    const reject=status=>socket.end('HTTP/1.1 '+status+' Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    socket.on('error',()=>socket.destroy());
    try{
      const access=await voiceAccess(env,req);
      if(access.status!==200){reject(access.status);return;}
      if(stopping||sockets.clients.size>=4){reject(503);return;}
      if(socket.destroyed)return;
      const {provider,apiKey,voice}=access.config;
      const {url,headers,setup}=liveProvider(provider,apiKey,voice);
      sockets.handleUpgrade(req,socket,head,client=>{
        const upstream=new WebSocket(url,{headers,handshakeTimeout:8000,perMessageDeflate:false,maxPayload:1024*1024});
        const stop=relayVoice(client,upstream,provider,setup,access.valid,async(input,context)=>{
          const result=await runMiraTool(env,'order.status',input.number?{number:input.number}:{id:context.orderId},
            {role:'owner',synthetic:context.synthetic});
          return {reply:result.reply};
        },{env,session:access.session});
        relays.add(stop);client.once('close',()=>relays.delete(stop));
      });
    }catch{if(!socket.destroyed)reject(503);}
  }
  server.on('upgrade',upgrade);
  return ()=>{stopping=true;server.off('upgrade',upgrade);for(const stop of relays)stop();sockets.close();};
}
