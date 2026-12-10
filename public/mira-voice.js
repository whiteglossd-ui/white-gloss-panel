export function supportsLiveVoice(win){
  return Boolean(win.isSecureContext&&(win.AudioContext||win.webkitAudioContext)&&win.AudioWorkletNode&&win.navigator.mediaDevices?.getUserMedia&&win.WebSocket);
}

// Instantiate and resume in the originating tap so iOS can play the first reply.
export function startLiveVoice(win,{provider,ready,listening,speaking,caption,command,fallback,denied,panelContext=null,currentContext=null,approval=()=>{},approvalDone=()=>{},approvalResult=()=>{},panelCommand=()=>{}}){
  const Context=win.AudioContext||win.webkitAudioContext;
  const context=new Context();
  let active=true,stream,mic,input,socket,next=0,inReply=false,accepted=false,timeout;
  let item='',firstSample=null;
  let sentContext='';
  function updateContext(){
    const current=currentContext?.()??panelContext;
    if(!current)return;
    const value=JSON.stringify({type:'context',...(current.page?{page:current.page}:{}),orderId:current.orderId,synthetic:current.synthetic,panelSpeech:current.panelSpeech===true});
    if(value!==sentContext){socket.send(value);sentContext=value;}
  }
  const playing=new Set();
  function silence(){
    for(const source of playing){source.onended=null;try{source.stop();}catch{}source.disconnect();}
    playing.clear();next=0;inReply=false;
  }
  function stop(){
    if(!active)return;
    active=false;win.clearTimeout(timeout);
    if(socket){socket.onclose=socket.onerror=socket.onmessage=null;socket.close();}
    if(mic){mic.port.onmessage=null;mic.disconnect();}
    input?.disconnect();stream?.getTracks().forEach(track=>track.stop());
    silence();if(context.state!=='closed')void context.close().catch(()=>{});
  }
  function failed(){if(active){stop();fallback();}}
  function play(bytes){
    if(!bytes.byteLength||bytes.byteLength%2)return;
    const pcm=new Int16Array(bytes),buffer=context.createBuffer(1,pcm.length,24000),out=buffer.getChannelData(0);
    for(let i=0;i<pcm.length;i++)out[i]=pcm[i]/32768;
    const source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);
    const start=Math.max(context.currentTime+0.025,next);
    if(start-context.currentTime>45){source.disconnect();failed();return;}
    if(item&&firstSample===null)firstSample=start;
    playing.add(source);next=start+buffer.duration;
    source.onended=()=>{
      playing.delete(source);source.disconnect();
      if(active&&!playing.size){inReply=false;listening();}
    };
    source.start(start);if(!inReply){inReply=true;speaking();}
  }
  const resumed=context.resume();
  async function begin(){
    try{
      const [configured]=await Promise.all([provider,resumed]);
      if(!active)return;
      if(!configured){failed();return;}
      await context.audioWorklet.addModule('/ki-live-processor.js');
      if(!active)return;
      const media=await win.navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if(!active){media.getTracks().forEach(track=>track.stop());return;}
      stream=media;
      const target=new URL('/api/ki-assistent/live',win.location.href);target.protocol='wss:';
      socket=new win.WebSocket(target.href);socket.binaryType='arraybuffer';
      timeout=win.setTimeout(failed,12000);
      socket.onclose=failed;socket.onerror=failed;
      socket.onmessage=event=>{
        if(!active)return;
        try{
          if(typeof event.data!=='string'){if(accepted)play(event.data);return;}
          const message=JSON.parse(event.data);
          if(message.type==='ready'&&!accepted){
            accepted=true;win.clearTimeout(timeout);
            updateContext();
            mic=new win.AudioWorkletNode(context,'mira-microphone',{numberOfOutputs:0});
            mic.port.onmessage=chunk=>{
              if(!active||socket.readyState!==1)return;
              if(socket.bufferedAmount>192000){failed();return;}
              updateContext();socket.send(chunk.data);
            };
            input=context.createMediaStreamSource(stream);input.connect(mic);ready(configured);
          }else if(message.type==='item'){item=message.id;firstSample=null;}
          else if(message.type==='interrupted'){
            if(item&&inReply&&firstSample!==null)socket.send(JSON.stringify({type:'played',id:item,ms:Math.max(0,Math.floor((context.currentTime-firstSample)*1000))}));
            item='';firstSample=null;silence();listening();
          }
          else if(message.type==='caption'&&message.text)caption(message.text);
          else if(message.type==='approval'&&accepted)approval(message);
          else if(message.type==='approval-done'&&accepted)approvalDone(message.id);
          else if(message.type==='approval-result'&&accepted)approvalResult(message.text);
          else if(message.type==='panel-command'&&accepted&&typeof message.text==='string')panelCommand(message.text,message.result);
          else if(message.type==='command'&&typeof message.text==='string'){stop();command(message.text);}
        }catch{failed();}
      };
    }catch(error){
      if(!active)return;
      if(error.name==='NotAllowedError'){stop();denied();}else failed();
    }
  }
  void begin();
  return {stop,armApproval(id){if(active&&accepted&&socket.readyState===1){updateContext();socket.send(JSON.stringify({type:'arm-approval',id}));}},readConfirmation(id){if(active&&accepted&&socket.readyState===1){updateContext();socket.send(JSON.stringify({type:'read-confirmation',id}));}},confirm(id){if(active&&accepted&&socket.readyState===1){updateContext();socket.send(JSON.stringify({type:'approval-click',id}));}}};
}
