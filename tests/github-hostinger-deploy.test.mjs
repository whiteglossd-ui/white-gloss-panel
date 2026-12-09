import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {chmod, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {isPanelGitHubBrowserJob} from '../scripts/github-browser-ci.mjs';

const runner = {
  GITHUB_ACTIONS: 'true', GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_REPOSITORY: 'new-account/white-gloss-panel', GITHUB_REPOSITORY_ID: '123456',
  GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'push',
  PANEL_RELEASE_TARGET: 'hostinger', PANEL_DEPLOY_REPOSITORY_ID: '123456',
};

test('browser evidence accepts the configured GitHub repository and isolated job only', () => {
  const browser = {...runner, RUNNER_OS: 'Linux', GITHUB_JOB: 'browser'};
  assert.equal(isPanelGitHubBrowserJob(browser, 'linux'), true);
  for (const overrides of [
    {GITHUB_JOB: 'check'}, {GITHUB_REPOSITORY_ID: '654321'},
    {PANEL_DEPLOY_REPOSITORY_ID: ''}, {GITHUB_SERVER_URL: 'https://example.invalid'},
  ]) assert.equal(isPanelGitHubBrowserJob({...browser, ...overrides}, 'linux'), false);
  assert.equal(isPanelGitHubBrowserJob(browser, 'darwin'), false);
  assert.equal(isPanelGitHubBrowserJob({...browser, GITHUB_REPOSITORY_ID: '1402426813', PANEL_DEPLOY_REPOSITORY_ID: ''}, 'linux'), true);
});

test('release reads main from the selected repository only after explicit activation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wg-panel-release-gate-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const bin = join(root, 'bin'), repo = join(root, 'repo'), log = join(root, 'requests');
  await mkdir(bin);
  await mkdir(repo);
  const env = {...process.env, ...runner, PATH: bin + ':' + process.env.PATH,
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
    PANEL_HOSTINGER_HOST: 'example.invalid', PANEL_HOSTINGER_PORT: '22',
    PANEL_HOSTINGER_SSH_KEY: 'synthetic', PANEL_HOSTINGER_KNOWN_HOSTS: 'synthetic',
    TEST_REQUESTS: log, GITHUB_STEP_SUMMARY: '',
  };
  for (const [name, script] of Object.entries({
    gh: 'printf "%s\\n" "$*" >> "$TEST_REQUESTS"\necho ffffffffffffffffffffffffffffffffffffffff',
    ssh: 'exit 42', scp: 'exit 42', curl: 'exit 42',
  })) {
    await writeFile(join(bin, name), '#!/bin/sh\n' + script + '\n');
    await chmod(join(bin, name), 0o700);
  }
  const git = (...args) => execFileSync('git', args, {cwd: repo, env, encoding:'utf8'}).trim();
  git('init', '--quiet');
  git('-c', 'user.name=CI-Test', '-c', 'user.email=ci@example.invalid', 'commit', '-qm', 'synthetic', '--allow-empty');
  env.GITHUB_SHA = git('rev-parse', 'HEAD');
  const script = fileURLToPath(new URL('../scripts/deploy-hostinger.sh', import.meta.url));
  const run = overrides => spawnSync('bash', [script], {cwd: repo, env:{...env, ...overrides}, encoding:'utf8'});
  for (const overrides of [
    {PANEL_DEPLOY_REPOSITORY_ID: ''}, {PANEL_RELEASE_TARGET: ''}, {GITHUB_REPOSITORY_ID:'654321'},
    {GITHUB_EVENT_NAME:'pull_request'}, {GITHUB_REF:'refs/heads/feature'}, {GITHUB_SERVER_URL:'https://example.invalid'},
  ]) {
    const result = run(overrides);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /freigeschalteten GitHub-Repository/);
  }
  await assert.rejects(readFile(log), {code:'ENOENT'});
  for (const event of ['push','workflow_dispatch']) {
    const result = run({GITHUB_EVENT_NAME:event});
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /kein Release ausgeführt/);
  }
  const calls = (await readFile(log, 'utf8')).trim().split('\n');
  assert.deepEqual(calls, Array(2).fill('api repos/new-account/white-gloss-panel/git/ref/heads/main --jq .object.sha'));
});

test('GitHub sends the archive through the narrow panel gateway and verifies the live release', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wg-panel-gateway-e2e-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const bin = join(root, 'bin'), repo = join(root, 'repo'), log = join(root, 'calls');
  const serverState = join(root,'active');
  await mkdir(bin);
  await mkdir(join(repo, 'dist/client'), {recursive:true});
  const env = {...process.env, ...runner, PATH:bin+':'+process.env.PATH,
    GIT_CONFIG_GLOBAL:'/dev/null', GIT_CONFIG_SYSTEM:'/dev/null', GITHUB_STEP_SUMMARY:'',
    PANEL_HOSTINGER_HOST:'host.example.invalid', PANEL_HOSTINGER_PORT:'22',
    PANEL_HOSTINGER_SSH_KEY:'synthetic', PANEL_HOSTINGER_KNOWN_HOSTS:'synthetic',
    TEST_STATE:serverState, TEST_LOG:log,
  };
  const stub=String.raw`
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const tool=path.basename(process.argv[1]), args=process.argv.slice(2), env=process.env;
const record=s=>fs.appendFileSync(env.TEST_LOG,s+'\n');
if(tool==='gh')console.log(env.GITHUB_SHA);
else if(tool==='ssh'){
  const destination=args.indexOf('white-gloss-ci@host.example.invalid');
  if(destination<0)process.exit(5);
  const [command,rev,digest,previous,...extra]=args.slice(destination+1);
  record(command);
  if(command==='panel-status'&&!rev)console.log(fs.readFileSync(env.TEST_STATE,'utf8'));
  else if(command==='panel-publish'&&!extra.length&&previous===fs.readFileSync(env.TEST_STATE,'utf8')&&
    ((rev===env.GITHUB_SHA&&previous===env.TEST_PREVIOUS)||(rev===env.TEST_PREVIOUS&&previous===env.GITHUB_SHA))){
    const body=fs.readFileSync(0);
    if(digest!==crypto.createHash('sha256').update(body).digest('hex')||body.toString()!=='test release')process.exit(6);
    fs.writeFileSync(env.TEST_STATE,rev);
  }else process.exit(7);
}else if(tool==='node'){
  if(args[0]==='scripts/package-ionos.mjs')fs.writeFileSync(args[1],'test release');
  else if(args[0]==='scripts/verify-live.mjs'&&args[1]===fs.readFileSync(env.TEST_STATE,'utf8')){
    record('verify:'+args[1]);
    if(env.TEST_VERIFY_FAIL==='yes'&&args[1]===env.GITHUB_SHA)process.exit(8);
  }else process.exit(9);
}else if(tool!=='npm')process.exit(10);`;
  for(const name of ['gh','node','ssh','scp','curl','npm']){
    const path=join(bin,name);
    await writeFile(path,'#!'+process.execPath+'\n'+stub);
    await chmod(path,0o700);
  }
  for(const asset of ['app.js','mailbox.js','assistant.js','unified-inbox.js','order-communication.js','chat-ui.js','customer-auth.js','kunde.js','kunde.css','chat.css','communication.css','style.css','enterprise.css','surface.css']){
    await writeFile(join(repo,'dist/client',asset),'synthetic '+asset);
  }
  const git=(...args)=>execFileSync('git',args,{cwd:repo,env,encoding:'utf8'}).trim();
  git('init','--quiet');
  git('remote','add','origin',new URL('file://'+repo).href);
  git('-c','user.name=CI-Test','-c','user.email=ci@example.invalid','commit','-qm','previous release','--allow-empty');
  env.TEST_PREVIOUS=git('rev-parse','HEAD');
  await writeFile(serverState,env.TEST_PREVIOUS);
  git('add','.');
  git('-c','user.name=CI-Test','-c','user.email=ci@example.invalid','commit','-qm','synthetic release');
  env.GITHUB_SHA=git('rev-parse','HEAD');
  const script=fileURLToPath(new URL('../scripts/deploy-hostinger.sh', import.meta.url));
  const result=spawnSync('bash',[script],{cwd:repo,env,encoding:'utf8',timeout:30000});
  assert.equal(result.status,0,result.stderr);
  assert.equal((await readFile(log,'utf8')).trim(),'panel-status\npanel-publish\npanel-status\nverify:'+env.GITHUB_SHA);
  assert.match(result.stdout,new RegExp('über HTTPS geprüft: '+env.GITHUB_SHA));
  await writeFile(serverState,env.TEST_PREVIOUS);
  const failed=spawnSync('bash',[script],{cwd:repo,env:{...env,TEST_VERIFY_FAIL:'yes'},encoding:'utf8',timeout:30000});
  assert.equal(failed.status,1,failed.stderr);
  assert.match(failed.stdout,new RegExp('Rollback über HTTPS bestätigt: '+env.TEST_PREVIOUS));
  assert.equal(await readFile(serverState,'utf8'),env.TEST_PREVIOUS);
  assert.doesNotMatch(failed.stdout,/Hostinger-Panel veröffentlicht/);
});
