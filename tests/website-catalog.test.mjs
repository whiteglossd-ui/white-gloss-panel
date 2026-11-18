import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {catalogQuote} from '../src/catalog.mjs';
import {publicWebsiteDocument, seedWebsiteDocument} from '../src/website-catalog.mjs';
import {readServicePrices} from '../src/worker.mjs';

const origin = 'https://panel.example.invalid';
const owner = 'owner@example.invalid';
const selection = {packageId: 'basis', classId: 'suv', extraIds: ['ozon'], delivery: 'Kunde bringt'};

async function setup(t){
  const env = {PANEL_ORIGIN: origin, OWNER_EMAIL_SHA256: digest(owner), CONFIG_KEY: Buffer.alloc(32, 9).toString('base64'), DB: new PanelDatabase(':memory:'), BUCKET: {}, ASSETS: {fetch: async () => new Response('shell')}};
  t.after(() => env.DB.close());
  const app = await createApplication(env);
  const raw = 'c'.repeat(64);
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw), owner, Date.now() + 600000, Date.now()).run();
  const cookie = '__Host-wg-session=' + raw;
  const post = (data, headers = {}) => app.fetch(new Request(origin + '/api/website-catalog', {method: 'POST', headers: {cookie, origin, 'Content-Type': 'application/json', ...headers}, body: JSON.stringify(data)}));
  return {env, app, cookie, post};
}

test('seeded website catalog is valid and hides internal prices', () => {
  const seeded = seedWebsiteDocument();
  const published = publicWebsiteDocument(seeded);
  assert.equal(published.services.some(item => item.id === 'basis'), true);
  assert.equal(published.services.some(item => item.id === 'keramik-ultra'), false);
  assert.equal(Object.hasOwn(published.services[0], 'internalCents'), false);
  assert.equal(published.card.name, 'White Gloss Detailing');
});

test('owner drafts, publishes and restores website content without rewriting existing orders', async t => {
  const {env, app, cookie, post} = await setup(t);
  const open = await (await app.fetch(new Request(origin + '/api/website-catalog', {headers: {cookie}}))).json();
  assert.equal(open.version, 0);
  assert.equal((await post({version: 0, action: 'save', document: {services: []}})).status, 400);
  assert.equal((await readServicePrices(env)).version, 0);
  const created = await app.fetch(new Request(origin + '/api/create', {method: 'POST', headers: {cookie, origin, 'Content-Type': 'application/json'}, body: JSON.stringify({synthetic: true, source: {name: 'Synthetischer Test'}, selection})}));
  assert.equal(created.status, 200);
  const before = await created.json();
  const draft = structuredClone(open.draft);
  draft.services.find(item => item.id === 'basis').priceCents = 19900;
  const published = await post({version: 0, action: 'publish', document: draft});
  assert.equal(published.status, 200);
  const body = await published.json();
  assert.equal(body.version, 1);
  assert.equal(body.published.services.find(item => item.id === 'basis').priceCents, 19900);
  assert.equal(body.history.length, 1);
  assert.equal((await readServicePrices(env)).prices.basis, 19900);
  const stored = await env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(before.id).first();
  assert.equal(JSON.parse(stored.data).source.amountCents, before.source.amountCents);
  const next = await app.fetch(new Request(origin + '/api/create', {method: 'POST', headers: {cookie, origin, 'Content-Type': 'application/json'}, body: JSON.stringify({synthetic: true, source: {name: 'Synthetischer Test'}, selection})}));
  assert.equal((await next.json()).source.amountCents, catalogQuote(selection, {basis: 19900}).totalCents);
  const stale = await post({version: 0, action: 'discard'});
  assert.equal(stale.status, 409);
  const restored = await post({version: 1, action: 'restore', historyVersion: 1});
  assert.equal(restored.status, 200);
  assert.equal((await restored.json()).draft.services.find(item => item.id === 'basis').priceCents, 19900);
  const removed = await post({version: 2, action: 'remove', serviceId: 'basis'});
  assert.equal(removed.status, 400);
  const gone = await post({version: 2, action: 'remove', serviceId: 'basis', confirm: 'basis'});
  assert.equal(gone.status, 200);
  const removedBody = await gone.json();
  assert.equal(removedBody.draft.services.some(item => item.id === 'basis'), false);
  assert.equal(removedBody.published.services.some(item => item.id === 'basis'), true);
});

test('public catalog is readable without a session and owner writes stay protected', async t => {
  const {app, post} = await setup(t);
  const open = await app.fetch(new Request(origin + '/api/public/website-catalog'));
  assert.equal(open.status, 200);
  const body = await open.json();
  assert.equal(body.services.some(item => item.id === 'basis'), true);
  assert.equal(JSON.stringify(body).includes('internalCents'), false);
  assert.equal((await post({version: 0, action: 'discard'}, {cookie: ''})).status, 401);
  assert.equal((await post({version: 0, action: 'discard'}, {origin: 'https://other.invalid'})).status, 403);
});
