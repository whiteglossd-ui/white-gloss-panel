// Führt GitHub einen Pull Request über den automatischen Merge zusammen, geschieht das
// mit dem Workflow-Token. Für solche Ereignisse startet GitHub keinen push-Lauf: die
// Prüfungen auf main und der Job „Hostinger panel release“ blieben aus. Dieses Skript
// stößt den vorhandenen Lauf „Panel checks“ auf main dann ausdrücklich an. Es prüft,
// baut und veröffentlicht selbst nichts und liest keinen Code aus dem Pull Request.
import {pathToFileURL} from 'node:url';

const REPOSITORY='whiteglossd-ui/white-gloss-panel',WORKFLOW='checks.yml',BOT='github-actions[bot]',COMMIT=/^[a-f0-9]{40}$/;

export async function releaseAfterAutoMerge({repository,headSha,headBranch,token,fetch=globalThis.fetch,attempts=18,pauseMs=10000,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),log=console.log}){
  if(repository!==REPOSITORY)throw Error('Unerwartetes Repository.');
  if(!COMMIT.test(headSha??''))throw Error('Ungültiger Commit des Pull Requests.');
  if(typeof headBranch!=='string'||!headBranch||headBranch.length>255)throw Error('Branch des Pull Requests fehlt.');
  if(typeof token!=='string'||!token)throw Error('GitHub-Token fehlt.');
  const api=async(path,{method='GET',query,body}={})=>{
    const url=new URL('https://api.github.com/repos/'+repository+path);for(const [key,value] of Object.entries(query??{}))url.searchParams.set(key,value);
    const response=await fetch(url,{method,headers:{accept:'application/vnd.github+json','x-github-api-version':'2022-11-28',authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    if(!response.ok)throw Error('GitHub-Anfrage fehlgeschlagen: '+method+' '+path+' → '+response.status);
    return response.status===204?null:response.json();
  };
  const skip=(reason,text)=>{log('::notice::'+text);return {dispatched:false,reason};};

  // Über Branch und Commit suchen: gilt auch, wenn der Branch nach dem Merge bereits gelöscht ist.
  const pulls=await api('/pulls',{query:{state:'all',base:'main',head:repository.split('/')[0]+':'+headBranch,per_page:'30'}});
  const pull=pulls.find(item=>item.head?.sha===headSha);
  if(!pull)return skip('no-pull-request','Kein Pull Request nach main für diesen geprüften Commit.');
  let detail;
  for(let attempt=1;;attempt++){
    detail=await api('/pulls/'+pull.number);
    if(detail.merged)break;
    if(detail.state!=='open'||!detail.auto_merge)return skip('no-auto-merge','Für diesen Pull Request steht kein automatischer Merge an.');
    if(attempt>=attempts)return skip('not-merged','Der automatische Merge ist noch nicht erfolgt; kein Release angestoßen.');
    await sleep(pauseMs);
  }
  // Einen eigenen Merge des Betreibers veröffentlicht der gewöhnliche push-Lauf.
  if(detail.merged_by?.login!==BOT)return skip('merged-by-operator','Merge durch den Betreiber: der push-Lauf veröffentlicht selbst.');
  const commit=detail.merge_commit_sha;if(!COMMIT.test(commit??''))throw Error('Merge-Commit konnte nicht eindeutig gelesen werden.');
  const main=(await api('/git/ref/heads/main')).object?.sha;
  if(main!==commit)return skip('main-moved','main zeigt bereits auf einen neueren Stand; dessen eigener Lauf veröffentlicht.');
  const runs=(await api('/actions/workflows/'+WORKFLOW+'/runs',{query:{branch:'main',head_sha:commit,per_page:'30'}})).workflow_runs??[];
  if(runs.some(item=>item.event==='push'||item.event==='workflow_dispatch'))return skip('run-exists','Für diesen Commit läuft auf main bereits „Panel checks“.');
  await api('/actions/workflows/'+WORKFLOW+'/dispatches',{method:'POST',body:{ref:'main'}});
  log('::notice::„Panel checks“ auf main für '+commit+' angestoßen. Veröffentlicht ist erst nach erfolgreichem Job „Hostinger panel release“.');
  return {dispatched:true,reason:'dispatched',commit};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_EVENT_NAME!=='workflow_run')throw Error('Nur im GitHub-Workflow nach abgeschlossenen Panelprüfungen ausführen.');
  await releaseAfterAutoMerge({repository:process.env.GITHUB_REPOSITORY,headSha:process.env.PR_HEAD_SHA,headBranch:process.env.PR_HEAD_BRANCH,token:process.env.GH_TOKEN});
}
