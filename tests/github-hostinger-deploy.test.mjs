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
