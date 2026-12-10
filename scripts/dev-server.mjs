import {createServer} from 'node:http';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {applicationEnvironment,createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {attachLiveVoice} from '../server/ki-live.mjs';
import {startChannelSync} from '../server/channel-sync.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';
import {nodeResponseHeaders} from '../server/http-headers.mjs';

function ensureClientBuild(){
  if(existsSync(resolve('dist/client/index.html'))&&existsSync(resolve('dist/pdf/library.mjs')))return;
  const result=spawnSync(process.execPath,['scripts/build.mjs'],{stdio:'inherit'});
  if(result.status!==0)throw Error('Build fehlgeschlagen.');
}

function resolveOrigin(){
  for(const candidate of [process.env.PANEL_ORIGIN,process.env.APP_URL]){
    if(!candidate)continue;
    try{
      const url=new URL(candidate);
      if(url.protocol==='https:')return url.origin;
    }catch{}
  }
  return 'https://panel.preview.local';
}

function readOrCreateSecret(filePath,bytes,encoding){
  if(existsSync(filePath))return readFileSync(filePath,'utf8').trim();
  const value=randomBytes(bytes).toString(encoding);
  writeFileSync(filePath,value,{mode:0o600});
  return value;
}

function isAllowedPreviewOrigin(originHeader,hostHeader,panelOrigin){
  if(!originHeader)return false;
  if(originHeader===panelOrigin)return true;
  try{
    const parsed=new URL(originHeader);
    if(hostHeader&&parsed.host===hostHeader)return true;
    if(['localhost','127.0.0.1','0.0.0.0'].includes(parsed.hostname))return true;
    if(parsed.hostname.endsWith('.run.app')||parsed.hostname.endsWith('.googleusercontent.com'))return true;
  }catch{}
  return false;
}

function isPublicOrRoleRoute(pathname){
  if(['/healthz','/book','/mitarbeiter','/kanzlei','/kunde'].includes(pathname))return true;
  return [
    '/auth/',
    '/portal/',
    '/android/',
    '/api/book',
    '/api/team-',
    '/api/advisor',
    '/api/website/',
    '/api/whatsapp/webhook',
    '/api/agent-bridge',
    '/api/agent-draft-bridge'
  ].some(prefix=>pathname.startsWith(prefix));
}

function adaptPreviewHeaders(response,panelOrigin,isHttps){
  const headers=nodeResponseHeaders(response);
  delete headers['x-frame-options'];
  delete headers['strict-transport-security'];
  if(typeof headers['content-security-policy']==='string'){
    headers['content-security-policy']=headers['content-security-policy']
      .replace(/frame-ancestors\s+[^;]+;?\s*/gi,'')
      .replace(/connect-src\s+'self'[^;]*/i,"connect-src 'self' ws: wss: https:");
  }
  if(typeof headers.location==='string'&&headers.location.startsWith(panelOrigin)){
    headers.location=headers.location.slice(panelOrigin.length)||'/';
  }
  if(isHttps&&headers['set-cookie']){
    const cookies=Array.isArray(headers['set-cookie'])?headers['set-cookie']:[headers['set-cookie']];
    headers['set-cookie']=cookies.map(cookie=>
      cookie.replace(/SameSite=(?:Lax|Strict)/i,'SameSite=None; Partitioned')
    );
  }
  return headers;
}

ensureClientBuild();

const port=Number(process.env.PORT??process.env.PANEL_PORT??3000);
const host=process.env.HOST??'0.0.0.0';
const dataDir=resolve(process.env.PANEL_DATA_DIR||resolve(tmpdir(),'white-gloss-panel-preview'));
mkdirSync(dataDir,{recursive:true,mode:0o700});

const panelOrigin=resolveOrigin();
const ownerEmail=(process.env.OWNER_EMAIL||'info@white-gloss.de').trim().toLowerCase();
const ownerEmailHash=process.env.OWNER_EMAIL_SHA256||digest(ownerEmail);
const configKey=process.env.CONFIG_KEY||readOrCreateSecret(resolve(dataDir,'config.key'),32,'base64');
const autoLogin=process.env.PREVIEW_AUTO_LOGIN!=='false';

const env=await applicationEnvironment({
  ...process.env,
  PANEL_ORIGIN:panelOrigin,
  OWNER_EMAIL_SHA256:ownerEmailHash,
  CONFIG_KEY:configKey,
  PANEL_DATA_DIR:dataDir,
  PANEL_ASSETS_DIR:resolve(process.env.PANEL_ASSETS_DIR||'dist/client')
});

const app=await createApplication(env);

const previewSessionToken=readOrCreateSecret(resolve(dataDir,'preview-session.token'),32,'hex');
const previewSessionHash=digest(previewSessionToken);
async function ensurePreviewSession(){
  const now=Date.now();
  await env.DB.prepare(
    'INSERT OR REPLACE INTO auth_sessions(hash,email,expires_at,last_at) VALUES(?,?,?,?)'
  ).bind(previewSessionHash,ownerEmail,now+30*86400000,now).run();
  await env.DB.prepare(
    'INSERT OR REPLACE INTO auth_session_preferences(session_hash,remember) VALUES(?,1)'
  ).bind(previewSessionHash).run();
}
if(autoLogin)await ensurePreviewSession();

let buffered=0;
const BUFFER_LIMIT=64*1024*1024;

const server=createServer(async(incoming,outgoing)=>{
  let size=0;
  try{
    const chunks=[];
    for await(const chunk of incoming){
      size+=chunk.length;
      buffered+=chunk.length;
      const limit=/^\/api\/(?:order-media|upload|cloud\/upload)\/[a-zA-Z0-9-]+(?:\?|$)/.test(incoming.url??'')?52428800:16*1024*1024;
      if(size>limit){outgoing.writeHead(413);outgoing.end('Anfrage zu groß');return;}
      if(buffered>BUFFER_LIMIT){outgoing.writeHead(503,{'Retry-After':'10'});outgoing.end('Server ausgelastet. Bitte gleich erneut versuchen.');return;}
      chunks.push(chunk);
    }

    const headers=new Headers();
    for(const [key,value] of Object.entries(incoming.headers)){
      if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(','):value);
    }
    headers.delete('oai-authenticated-user-email');

    if(isAllowedPreviewOrigin(headers.get('origin'),incoming.headers.host,panelOrigin)){
      headers.set('origin',panelOrigin);
    }

    const target=new URL(incoming.url||'/',panelOrigin);
    if(target.origin!==panelOrigin){outgoing.writeHead(400);outgoing.end();return;}

    const existingCookie=headers.get('cookie')??'';
    const hasAnySession=/(?:^|;\s*)__Host-wg-(?:session|team|advisor)=/.test(existingCookie);
    if(autoLogin&&!hasAnySession&&!isPublicOrRoleRoute(target.pathname)){
      await ensurePreviewSession();
      headers.set('cookie',existingCookie?`${existingCookie}; __Host-wg-session=${previewSessionToken}`:`__Host-wg-session=${previewSessionToken}`);
    }

    const request=new Request(target,{
      method:incoming.method,
      headers,
      ...(!['GET','HEAD'].includes(incoming.method??'GET')?{body:Buffer.concat(chunks)}:{})
    });

    const response=await app.fetch(request);
    const isHttps=incoming.headers['x-forwarded-proto']==='https'||Boolean(process.env.APP_URL?.startsWith('https://'));
    outgoing.writeHead(response.status,adaptPreviewHeaders(response,panelOrigin,isHttps));
    if(incoming.method==='HEAD'||!response.body){outgoing.end();return;}
    for await(const chunk of response.body){
      if(!outgoing.write(chunk))await new Promise(done=>outgoing.once('drain',done));
    }
    outgoing.end();
  }catch(error){
    console.error('[dev-server] Request error:',error);
    if(!outgoing.headersSent)outgoing.writeHead(500);
    outgoing.end('Verarbeitung fehlgeschlagen.');
  }finally{
    buffered-=size;
  }
});

const stopVoice=await attachLiveVoice(server,env);
const stopSync=startChannelSync(env);

server.headersTimeout=10000;
server.requestTimeout=180000;
server.keepAliveTimeout=5000;
server.listen(port,host,()=>{
  console.log(`White-Gloss-Panel dev server listening on http://${host}:${port}`);
});

for(const signal of ['SIGTERM','SIGINT']){
  process.once(signal,()=>{
    stopVoice();
    stopSync();
    server.close(async()=>{
      await chatNotificationsSettled();
      env.DB.close();
      process.exit(0);
    });
  });
}
