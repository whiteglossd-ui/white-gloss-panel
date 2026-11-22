// Approved browser CI only: synthetic TLS transport for native cookie delivery.
// Importing this module never generates a certificate or opens a listener.
import {createServer} from 'node:https';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,chmod,rm} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {nodeResponseHeaders} from '../server/http-headers.mjs';
import {isForgejoBrowserJob} from '../scripts/forgejo-browser-ci.mjs';

function assertGitHubBrowserJob(){
 const workspace=process.env.GITHUB_WORKSPACE,temporary=process.env.RUNNER_TEMP;
 if(process.platform!=='linux'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_OS!=='Linux'||process.env.GITHUB_JOB!=='browser'||process.env.GITHUB_REPOSITORY!=='White-Gloss/white-gloss-panel'||!(/^[1-9]\d*$/).test(process.env.GITHUB_RUN_ID??'')||!workspace||resolve(workspace)!==process.cwd()||!temporary||!isAbsolute(temporary))throw Error('WG_CI_TLS_BLOCKED: Synthetischer HTTPS-Transport ist ausschließlich im echten GitHub-Browserjob erlaubt.');
}

export async function startCiHttpsTransport(handle){
 const forgejo=isForgejoBrowserJob();
 if(!forgejo)assertGitHubBrowserJob();
 const baseDirectory=forgejo?tmpdir():process.env.RUNNER_TEMP;
 const directory=await mkdtemp(join(baseDirectory,'wg-auth-tls-'));
 let key,cert;
 try{
  const keyPath=join(directory,'key.pem'),certPath=join(directory,'cert.pem');
  try{await promisify(execFile)('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',keyPath,'-out',certPath,'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{timeout:15000});}catch{throw Error('Temporäres CI-TLS-Zertifikat konnte nicht erstellt werden.');}
  await chmod(keyPath,0o600);await chmod(certPath,0o600);[key,cert]=await Promise.all([readFile(keyPath),readFile(certPath)]);
 }finally{await rm(directory,{recursive:true,force:true});}
 let origin;
 const server=createServer({key,cert},async(incoming,outgoing)=>{
  try{
   if(!origin||incoming.headers.host!==new URL(origin).host||!incoming.url?.startsWith('/')||incoming.url.startsWith('//')){outgoing.writeHead(400);outgoing.end();return;}
   const url=new URL(incoming.url,origin);if(url.origin!==origin){outgoing.writeHead(400);outgoing.end();return;}
   const chunks=[];let size=0;
   for await(const chunk of incoming){size+=chunk.length;if(size>1024*1024){outgoing.writeHead(413);outgoing.end();return;}chunks.push(chunk);}
   const headers=new Headers();for(const [name,value] of Object.entries(incoming.headers))if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(','):value);
   // The production adapter also strips this legacy trusted-worker header.
   // Cookie and Origin come from the real browser request, without synthesis.
   headers.delete('oai-authenticated-user-email');
   const method=incoming.method??'GET',request=new Request(url,{method,headers,...(!['GET','HEAD'].includes(method)?{body:Buffer.concat(chunks)}:{})});
   const response=await handle(request);outgoing.writeHead(response.status,nodeResponseHeaders(response));
   if(method==='HEAD'){outgoing.end();return;}outgoing.end(Buffer.from(await response.arrayBuffer()));
  }catch{if(!outgoing.headersSent)outgoing.writeHead(500);outgoing.end('Synthetische CI-Anfrage fehlgeschlagen.');}
 });
 server.headersTimeout=10000;server.requestTimeout=20000;server.keepAliveTimeout=1000;
 const close=async()=>{server.closeAllConnections();if(server.listening)await new Promise((resolveClose,reject)=>server.close(error=>error?reject(error):resolveClose()));};
 try{
  await new Promise((resolveListen,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolveListen();});});
  const address=server.address();if(!address||typeof address==='string'||address.address!=='127.0.0.1')throw Error('CI-TLS muss ausschließlich an Loopback gebunden sein.');
  origin='https://127.0.0.1:'+address.port;return {origin,close};
 }catch(error){await close();throw error;}
}
