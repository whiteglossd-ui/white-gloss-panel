const path='/webhook/white-gloss-panel-agent-pilot-v1';
const fixtures=Object.freeze({
  interior:Object.freeze({channel:'Website',vehicle:'VW Golf',service:'Innenaufbereitung',location:'Horb',photoCount:0,appointmentWish:'Freitag'}),
  ceramic:Object.freeze({channel:'WhatsApp',vehicle:null,service:'Keramikversiegelung',location:null,photoCount:0,appointmentWish:null})
});
const running=new WeakSet();
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function configuration(env){
  const origin=env.WG_N8N_PILOT_ORIGIN,key=env.WG_N8N_PILOT_KEY;
  if(typeof origin!=='string'||!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.srv[0-9]{1,14}\.hstgr\.cloud$/u.test(origin))return null;
  if(typeof key!=='string'||!/^[a-zA-Z0-9_-]{32,160}$/u.test(key))return null;
  return {url:origin+path,key};
}
export const n8nPanelPilotConfigured=env=>configuration(env)!==null;
async function boundedJSON(message,limit){
  if(!/^application\/json(?:;|$)/i.test(message.headers.get('content-type')||''))throw new Error('content type');
  if(!message.body||Number(message.headers.get('content-length'))>limit)throw new Error('size');
  const reader=message.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let buffer='',size=0;
  try{
    while(true){
      const chunk=await reader.read();
      if(chunk.done)break;
      size+=chunk.value.byteLength;
      if(size>limit){void reader.cancel().catch(()=>{});throw new Error('size');}
      buffer+=decoder.decode(chunk.value,{stream:true});
    }
    return JSON.parse(buffer+decoder.decode());
  }finally{reader.releaseLock();}
}
const fields=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const validText=(value,max)=>typeof value==='string'&&value.length<=max&&value.trim().length>0;
export async function handleN8nPanelPilot(env,request,isOwner){
  if(!isOwner)return json({error:'Nur für den Betreiber.'},403);
  const target=configuration(env);
  if(request.method==='GET')return json({configured:!!target});
  if(request.method!=='POST')return json({error:'Nur GET und POST erlaubt.'},405);
  if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Ungültiger Ursprung.'},403);
  let input;
  try{input=await boundedJSON(request,128);}catch{return json({error:'Ungültiger Testfall.'},400);}
  if(!fields(input,['caseId'])||typeof input.caseId!=='string'||!Object.hasOwn(fixtures,input.caseId))return json({error:'Nur die vorgegebenen Testfälle sind erlaubt.'},400);
  if(!target)return json({error:'n8n-Testverbindung ist nicht eingerichtet.'},503);
  if(running.has(env))return json({error:'Ein n8n-Test läuft bereits.'},409);
  const caseId=input.caseId;
  running.add(env);
  try{
    const response=await (env.WG_N8N_PILOT_FETCH??fetch)(target.url,{
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/json','Accept':'application/json','X-White-Gloss-Pilot-Key':target.key},
      body:JSON.stringify({version:1,caseId,testOnly:true,inquiry:fixtures[caseId]})
    });
    if(!response.ok){void response.body?.cancel().catch(()=>{});throw new Error('provider');}
    const result=await boundedJSON(response,8192);
    if(!fields(result,['version','caseId','summary','missing','replyDraft'])||result.version!==1||result.caseId!==caseId||
        !validText(result.summary,800)||!Array.isArray(result.missing)||result.missing.length>12||
        !result.missing.every(item=>validText(item,180))||!validText(result.replyDraft,2200))throw new Error('payload');
    return json({...result,testOnly:true});
  }catch{return json({error:'n8n hat keinen gültigen Testentwurf geliefert. Es wurde nichts gespeichert oder verschickt.'},502);}
  finally{running.delete(env);}
}
