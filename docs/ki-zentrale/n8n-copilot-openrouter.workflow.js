// n8n-Workflow „Copilot OpenRouter Route“ (Workflow SDK). Sicherung der Fassung, die in n8n läuft. Enthält keine Geheimnisse.
// Kurzer Weg des Panel-Copiloten: Panel, n8n, OpenRouter. tests/copilot-weg.test.mjs führt genau diesen Code aus.
import { workflow, node, trigger, ifElse, newCredential, expr } from '@n8n/workflow-sdk';

const eingang = trigger({ type: 'n8n-nodes-base.webhook', version: 2.2, config: { name: 'Eingang vom Panel', position: [0, 300], parameters: { httpMethod: 'POST', path: 'copilot-openrouter', responseMode: 'responseNode', options: {} } } });
const pruefen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Prüfen', position: [220, 300], parameters: { jsCode: `// Nur Briefe vom White-Gloss-Panel: Aufbau, Zeit und Grenzen. Die Signatur prüft der nächste Schritt.
const { body = {}, headers = {} } = $input.first().json;
const form = body.v === 1 && ['id', 'art', 'daten'].every((k) => typeof body[k] === 'string') && Number.isInteger(body.zeit) && body.art === 'copilot.frage' && body.daten.length <= 400000;
let d = null;
try { d = form ? JSON.parse(body.daten) : null; } catch (e) { d = null; }
const modelle = Array.isArray(d?.modelle) ? d.modelle : [];
const ok = form && modelle.length >= 1 && modelle.length <= 3 && modelle.every((m) => typeof m === 'string' && /^[a-z0-9-]+\\/[a-z0-9._:-]+$/i.test(m))
  && Array.isArray(d.nachrichten) && d.nachrichten.length >= 1 && d.nachrichten.length <= 60
  && ['low', 'medium', 'high'].includes(d.denken)
  && Number.isInteger(d.maxTokens) && d.maxTokens >= 16 && d.maxTokens <= 8000
  && Number.isInteger(d.sekunden) && d.sekunden >= 5 && d.sekunden <= 130;
return [{ json: {
  id: ok ? body.id : '',
  frisch: ok && Math.abs(Date.now() - body.zeit) <= 300000,
  signatur: String(headers['x-wg-signatur'] || ''),
  text: ok ? ['panel', body.id, body.zeit, body.art, body.daten].join('.') : 'ungueltig',
  zeitlimit: ok ? d.sekunden * 1000 : 5000,
  // Fällt ein Modell aus, nimmt OpenRouter von selbst das nächste. Anbieter, die mit Eingaben trainieren, sind gesperrt.
  anfrage: ok ? { models: modelle, messages: d.nachrichten, max_tokens: d.maxTokens, reasoning: { effort: d.denken }, provider: { data_collection: 'deny' } } : null,
} }];` } } });
const signatur = node({ type: 'n8n-nodes-base.crypto', version: 2, config: { name: 'Signatur berechnen', position: [440, 300], parameters: { action: 'hmac', type: 'SHA256', value: expr('{{ $json.text }}'), dataPropertyName: 'erwartet', encoding: 'hex' }, credentials: { crypto: newCredential('Crypto account', 'EJ23Hxbv9aYhFiTi') } } });
const echt = ifElse({ version: 2.2, config: { name: 'Echt und frisch?', position: [660, 300], parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ leftValue: expr('{{ $json.erwartet === $json.signatur && $json.frisch === true }}'), rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} } } });
const fragen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'OpenRouter fragen', position: [880, 200], onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://openrouter.ai/api/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openRouterApi', sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.anfrage) }}'), options: { redirect: { redirect: { followRedirects: false } }, response: { response: { fullResponse: true, neverError: true } }, timeout: expr('{{ $json.zeitlimit }}') } }, credentials: { openRouterApi: newCredential('OpenRouter account', 'n5juN3xdDiccoRcp') } } });
const kuerzen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Antwort kürzen', position: [1100, 200], parameters: { jsCode: `// Nur das Nötige geht zurück. Fehler kommen mit Nummer, damit das Panel sie verständlich erklären kann.
const { id } = $('Prüfen').first().json;
const r = $input.first().json;
const b = r.body && typeof r.body === 'object' ? r.body : {};
const wahl = Array.isArray(b.choices) ? b.choices[0] : null;
const fehler = b.error || wahl?.error || null;
const text = typeof wahl?.message?.content === 'string' ? wahl.message.content : '';
return [{ json: {
  ok: true,
  id,
  status: fehler ? Number(fehler.code) || 502 : Number(r.statusCode) || 0,
  grund: fehler ? String(fehler.metadata?.reason || fehler.message || '').slice(0, 200) : '',
  modell: String(b.model || ''),
  text: fehler ? '' : text.slice(0, 30000),
  ende: String(wahl?.finish_reason || ''),
  ein: Number(b.usage?.prompt_tokens) || 0,
  aus: Number(b.usage?.completion_tokens) || 0,
  kosten: Number.isFinite(b.usage?.cost) ? b.usage.cost : null,
  quellen: [...new Set((wahl?.message?.annotations || []).map((a) => a?.url_citation?.url).filter((u) => typeof u === 'string'))].slice(0, 5),
} }];` } } });
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.4, config: { name: 'Antwort an das Panel', position: [1320, 200], parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json) }}'), options: { responseCode: 200 } } } });
const abgelehnt = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.4, config: { name: 'Abgelehnt', position: [880, 420], parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify({ ok: false }) }}'), options: { responseCode: 401 } } } });

export default workflow('copilot-openrouter', 'Copilot OpenRouter Route', { settings: { executionOrder: 'v1', timezone: 'Europe/Berlin', executionTimeout: 140, saveDataSuccessExecution: 'none', saveDataErrorExecution: 'none' } })
  .add(eingang)
  .to(pruefen)
  .to(signatur)
  .to(echt.onTrue(fragen.to(kuerzen.to(antwort))).onFalse(abgelehnt));
