import {attachLiveVoice} from './ki-live.mjs';
import {panelConnections} from './panel-connections.mjs';
import {checkVoice} from './ki-assistent.mjs';
import {startChannelSync} from './channel-sync.mjs';
import {ReadableStream} from 'node:stream/web';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createApplication,applicationEnvironment,requestBodyLimit} from './application.mjs';
import {chatNotificationsSettled} from './chat.mjs';
import {nodeResponseHeaders} from './http-headers.mjs';
export function assertIonosRuntime(variables=process.env,platform=process.platform,cwd=process.cwd()){
  if(platform!=='linux'||!cwd.startsWith('/srv/white-gloss-panel/')||variables.NODE_ENV!=='production'||variables.PANEL_BIND!=='127.0.0.1'||!/^\/var\/lib\/white-gloss-panel\//.test(variables.PANEL_DATA_DIR??''))throw Error('WG_LOCAL_HOSTING_BLOCKED: Der Panelserver darf ausschließlich im freigegebenen Hostinger-Verzeichnis starten.');
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  assertIonosRuntime();process.umask(0o077);const env=await applicationEnvironment();env.websiteFetch=fetch;const app=await createApplication(env);const port=Number(env.PANEL_PORT??3101);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Ungültiger Port.');
  // Request bodies are held in memory; all of them together stay below 120 MB so parallel uploads cannot exhaust the 512 MB service limit.
  let buffered=0;const BUFFER_LIMIT=120_000_000;
  const server=createServer(async(incoming,outgoing)=>{let size=0;try{const chunks=[];for await(const chunk of incoming){size+=chunk.length;buffered+=chunk.length;if(size>requestBodyLimit(incoming.url)){outgoing.writeHead(413);outgoing.end('Anfrage zu groß');return;}if(buffered>BUFFER_LIMIT){outgoing.writeHead(503,{'Retry-After':'10'});outgoing.end('Server ausgelastet. Bitte gleich erneut versuchen.');return;}chunks.push(chunk);}const headers=new Headers();for(const [key,value] of Object.entries(incoming.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(','):value);headers.delete('oai-authenticated-user-email');const target=new URL(incoming.url,env.PANEL_ORIGIN);if(target.origin!==env.PANEL_ORIGIN){outgoing.writeHead(400);outgoing.end();return;}const request=new Request(target,{method:incoming.method,headers,...(!['GET','HEAD'].includes(incoming.method)?{body:new ReadableStream({start(controller){for(const chunk of chunks)controller.enqueue(chunk);controller.close();chunks.length=0;}}),duplex:'half'}:{})});const response=await app.fetch(request);outgoing.writeHead(response.status,nodeResponseHeaders(response));if(incoming.method==='HEAD'||!response.body){outgoing.end();return;}for await(const chunk of response.body)if(!outgoing.write(chunk))await new Promise(resolve=>outgoing.once('drain',resolve));outgoing.end();}catch{if(!outgoing.headersSent)outgoing.writeHead(500);outgoing.end('Verarbeitung fehlgeschlagen.');}finally{buffered-=size;}});
  const stopVoice=await attachLiveVoice(server,env);
  const stopSync=startChannelSync(env);
  const checkConnections=()=>panelConnections(env,{live:true,voiceCheck:()=>checkVoice(env,{diagnostic:true})})
    .catch(()=>console.warn('Automatischer Verbindungscheck konnte nicht abgeschlossen werden.'));
  const diagnostics=setInterval(checkConnections,15*60000);diagnostics.unref();
  void checkConnections();
  server.headersTimeout=10000;server.requestTimeout=600000;server.keepAliveTimeout=5000;server.listen(port,'127.0.0.1',()=>console.log('White-Gloss-Panel bereit.'));for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{stopVoice();stopSync();clearInterval(diagnostics);server.close(async()=>{await chatNotificationsSettled();env.DB.close();process.exit(0);});});
}
