import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const origin='https://panel.white-gloss.de';
const assets=['app.js','mailbox.js','assistant.js','unified-inbox.js','order-communication.js','chat-ui.js',
  'mira-panel.js','proactive-cards.js','chef-cockpit.css','ki-assistent.css','book.js','protocol-form.js','order-gallery.js','calendar-sources.js','sw.js',
  'customer-auth.js','kunde.js','kunde.css','chat.css','communication.css','style.css','enterprise.css','surface.css'];
const protectedRoutes=['/api/ki-assistent','/api/ki-assistent/actions','/api/ki-assistent/tools'];
const requireCondition=(ok,message)=>{if(!ok)throw Error(message);};

export async function verifyLive(commit,{fetchImpl=fetch,assetDirectory=null,readAsset=readFile}={}){
  requireCondition(/^[a-f0-9]{40}$/.test(commit??''),'Vollständiger Release-Commit fehlt.');
  const get=path=>fetchImpl(new URL(path,origin),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  const version='?release='+commit;
  const health=await get('/healthz'+version);
  requireCondition(health.status===200&&(await health.text()).trim()==='ok'&&health.headers.get('x-panel-commit')===commit,
    'Öffentliche Panel-Gesundheitsprüfung oder Commitheader fehlgeschlagen.');
  const login=await get('/auth/login');
  requireCondition(login.status===200&&/text\/html/i.test(login.headers.get('content-type')||'')&&(await login.text()).includes('White Gloss'),
    'Panel-Anmeldung nicht erreichbar.');
  await Promise.all(protectedRoutes.map(async path=>{
    const response=await get(path+version);
    requireCondition(response.status===401&&/application\/json/i.test(response.headers.get('content-type')||''),'Mira-Endpunkt nicht erreichbar oder ungeschützt: '+path);
  }));
  if(assetDirectory)await Promise.all(assets.map(async name=>{
    const [remote,local]=await Promise.all([get('/'+name+version),readAsset(assetDirectory+'/'+name)]);
    requireCondition(remote.status===200&&Buffer.from(await remote.arrayBuffer()).equals(local),'Öffentliche Paneldatei stimmt nicht überein: '+name);
  }));
  return {commit,health:true,login:true,mira:protectedRoutes.length,assets:assetDirectory?assets.length:0};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{const result=await verifyLive(process.argv[2],{assetDirectory:process.argv[3]??null});console.log(JSON.stringify(result));}
  catch(error){console.error(error.message);process.exitCode=1;}
}
