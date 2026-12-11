// GitHub starts no push workflow for a merge performed with the workflow token.
// These cases pin when the release is dispatched instead; every GitHub answer is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {releaseAfterAutoMerge} from '../scripts/release-after-auto-merge.mjs';

const repository='whiteglossd-ui/white-gloss-panel',headSha='a1'.repeat(20),mergeSha='b2'.repeat(20),headBranch='codex/synthetic-change';
const merged={state:'closed',merged:true,merged_by:{login:'github-actions[bot]'},merge_commit_sha:mergeSha,auto_merge:null};
const waiting={state:'open',merged:false,merged_by:null,merge_commit_sha:null,auto_merge:{merge_method:'squash'}};
function github({pulls=[{number:7,head:{sha:headSha}}],details=[merged],main=mergeSha,runs=[],dispatchStatus=204}={}){
  const calls=[];let detail=0;
  const json=value=>new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}});
  const fetch=async(url,options={})=>{
    const target=new URL(url),method=options.method??'GET';calls.push({method,path:target.pathname,query:Object.fromEntries(target.searchParams),body:options.body??null,authorization:options.headers?.authorization});
    assert.equal(target.origin,'https://api.github.com');
    const path=target.pathname.replace('/repos/'+repository,'');
    if(method==='GET'&&path==='/pulls')return json(pulls);
    if(method==='GET'&&path==='/pulls/7')return json(details[Math.min(detail++,details.length-1)]);
    if(method==='GET'&&path==='/git/ref/heads/main')return json({object:{sha:main}});
    if(method==='GET'&&path==='/actions/workflows/checks.yml/runs')return json({workflow_runs:runs});
    if(method==='POST'&&path==='/actions/workflows/checks.yml/dispatches')return new Response(null,{status:dispatchStatus});
    return new Response('{}',{status:404});
  };
  return {fetch,calls,dispatches:()=>calls.filter(call=>call.method==='POST')};
}
const run=(api,overrides={})=>releaseAfterAutoMerge({repository,headSha,headBranch,token:'synthetic-token',fetch:api.fetch,attempts:3,sleep:async()=>{},log:()=>{},...overrides});

test('a merge performed by the workflow token dispatches exactly one main release run',async()=>{
  const api=github(),result=await run(api);
  assert.deepEqual(result,{dispatched:true,reason:'dispatched',commit:mergeSha});
  const [dispatch]=api.dispatches();assert.equal(api.dispatches().length,1);assert.deepEqual(JSON.parse(dispatch.body),{ref:'main'});
  const list=api.calls.find(call=>call.path.endsWith('/pulls'));assert.deepEqual(list.query,{state:'all',base:'main',head:'whiteglossd-ui:'+headBranch,per_page:'30'});
  assert.ok(api.calls.every(call=>call.authorization==='Bearer synthetic-token'));
});
test('the release waits until the pending automatic merge has completed',async()=>{
  const pauses=[],api=github({details:[waiting,waiting,merged]}),result=await run(api,{sleep:async ms=>{pauses.push(ms);},pauseMs:25});
  assert.equal(result.reason,'dispatched');assert.deepEqual(pauses,[25,25]);assert.equal(api.dispatches().length,1);
});
test('an operator merge is left to its own push run',async()=>{
  const api=github({details:[{...merged,merged_by:{login:'White-Gloss'}}]});
  assert.deepEqual(await run(api),{dispatched:false,reason:'merged-by-operator'});assert.equal(api.dispatches().length,0);
});
test('an existing main run for the merge commit is never duplicated',async()=>{
  for(const event of ['push','workflow_dispatch']){const api=github({runs:[{event}]});assert.deepEqual(await run(api),{dispatched:false,reason:'run-exists'});assert.equal(api.dispatches().length,0);}
  const unrelated=github({runs:[{event:'pull_request'}]});assert.equal((await run(unrelated)).reason,'dispatched');
});
test('a newer main commit, an open pull request and an unrelated commit dispatch nothing',async()=>{
  const moved=github({main:'c3'.repeat(20)});assert.deepEqual(await run(moved),{dispatched:false,reason:'main-moved'});
  const open=github({details:[waiting]});assert.deepEqual(await run(open),{dispatched:false,reason:'not-merged'});
  const manual=github({details:[{...waiting,auto_merge:null}]});assert.deepEqual(await run(manual),{dispatched:false,reason:'no-auto-merge'});
  const closed=github({details:[{...waiting,state:'closed',auto_merge:null}]});assert.deepEqual(await run(closed),{dispatched:false,reason:'no-auto-merge'});
  const other=github({pulls:[{number:7,head:{sha:'d4'.repeat(20)}}]});assert.deepEqual(await run(other),{dispatched:false,reason:'no-pull-request'});
  for(const api of [moved,open,manual,closed,other])assert.equal(api.dispatches().length,0);
});
test('invalid input and GitHub errors fail before any release is requested',async()=>{
  const api=github();
  await assert.rejects(run(api,{headSha:'not-a-commit'}),/Commit/);await assert.rejects(run(api,{repository:'Other/repository'}),/Repository/);
  await assert.rejects(run(api,{headBranch:''}),/Branch/);await assert.rejects(run(api,{token:''}),/Token/);assert.equal(api.calls.length,0);
  const refused=github({dispatchStatus:403});await assert.rejects(run(refused),/403/);
  const broken=github({details:[{...merged,merge_commit_sha:'unexpected'}]});await assert.rejects(run(broken),/Merge-Commit/);assert.equal(broken.dispatches().length,0);
});
