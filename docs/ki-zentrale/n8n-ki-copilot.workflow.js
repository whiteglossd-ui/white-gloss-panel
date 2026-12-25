// n8n-Workflow „KI-Copilot Ablauf“ (Workflow SDK). Sicherung der Fassung, die in n8n läuft. Enthält keine Geheimnisse.
import { workflow, node, trigger, ifElse, switchCase, newCredential, expr } from '@n8n/workflow-sdk';

const eingang = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Eingang vom Panel', position: [0, 300], parameters: { httpMethod: 'POST', path: 'ki-copilot', responseMode: 'responseNode', options: {} } } });
const pruefen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Prüfen', position: [220, 300], parameters: { jsCode: `// Prüft Aufbau, Art und Zeit. Die Signatur prüft der nächste Schritt.
const { body = {}, headers = {} } = $input.first().json;
const ok = body.v === 1 && ['id', 'art', 'daten'].every((k) => typeof body[k] === 'string') && Number.isInteger(body.zeit) && body.art === 'copilot.auftrag';
const frisch = ok && Math.abs(Date.now() - body.zeit) <= 300000;
return [{ json: {
  brief: ok ? body : {},
  frisch,
  signatur: String(headers['x-wg-signatur'] || ''),
  text: ok ? ['panel', body.id, body.zeit, body.art, body.daten].join('.') : 'ungueltig',
} }];` } } });
const signatur = node({ type: 'n8n-nodes-base.crypto', version: 2, config: { name: 'Signatur berechnen', position: [440, 300], parameters: { action: 'hmac', value: expr('{{ $json.text }}'), dataPropertyName: 'erwartet' }, credentials: { crypto: newCredential('Crypto account', 'EJ23Hxbv9aYhFiTi') } } });
const echt = ifElse({ version: 2.2, config: { name: 'Echt und frisch?', position: [660, 300], parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ leftValue: expr('{{ $json.erwartet === $json.signatur && $json.frisch === true }}'), rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} } } });
const angenommen = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.4, config: { name: 'Angenommen', position: [880, 200], parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify({ ok: true, id: $json.brief.id }) }}'), options: { responseCode: 200 } } } });
const abgelehnt = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.4, config: { name: 'Abgelehnt', position: [880, 420], parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify({ ok: false }) }}'), options: { responseCode: 401 } } } });
const start = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Auftrag starten', position: [1100, 200], parameters: { jsCode: `const { brief } = $('Prüfen').first().json;
return [{ json: { ereignis: brief.id, auftrag: JSON.parse(brief.daten).auftrag, runde: 1, github: null } }];` } } });
const anfragen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Schritt anfragen', position: [1320, 200], parameters: { jsCode: `// Eine Runde = ein Schritt im Panel. Die Kennung wirkt dort genau einmal.
const { ereignis, auftrag, runde, github } = $input.first().json;
if (runde > 600) throw new Error('Zu viele Runden, Auftrag gestoppt.');
const daten = JSON.stringify({ auftrag, github });
const brief = { v: 1, id: ereignis + ':auftrag_schritt:' + runde, zeit: Date.now(), art: 'auftrag_schritt', daten };
return [{ json: { ereignis, auftrag, runde, brief, text: ['n8n', brief.id, brief.zeit, brief.art, brief.daten].join('.') } }];` } } });
const unterschreiben = node({ type: 'n8n-nodes-base.crypto', version: 2, config: { name: 'Unterschreiben', position: [1540, 200], parameters: { action: 'hmac', value: expr('{{ $json.text }}'), dataPropertyName: 'signatur' }, credentials: { crypto: newCredential('Crypto account', 'EJ23Hxbv9aYhFiTi') } } });
const panel = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'An das Panel', position: [1760, 200], retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, parameters: { method: 'POST', url: 'https://panel.white-gloss.de/api/n8n/eingang', sendHeaders: true, headerParameters: { parameters: [{ name: 'x-wg-signatur', value: expr('{{ $json.signatur }}') }] }, sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.brief) }}'), options: { timeout: 170000 } } } });
const lesen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Antwort lesen', position: [1980, 200], parameters: { jsCode: `// Das Panel sagt, was als Nächstes kommt. Unbekanntes beendet den Ablauf.
const antwort = $input.first().json;
const { ereignis, auftrag, runde } = $('Schritt anfragen').first(0, $runIndex).json;
// Doppelt heißt: Das Panel arbeitet noch an dieser Runde. Kurz warten, dann neu fragen.
const w = antwort.doppelt ? { tun: 'warten', sekunden: 30 } : JSON.parse(antwort.ergebnis);
const tun = ['weiter', 'warten', 'github', 'merge', 'ende'].includes(w.tun) ? w.tun : 'ende';
const repo = /^[A-Za-z0-9-]+\\/[A-Za-z0-9._-]+$/.test(w.repo || '') ? w.repo : '';
if (['github', 'merge'].includes(tun) && !repo) throw new Error('Kein gültiges Repository.');
return [{ json: { ereignis, auftrag, runde: runde + 1, github: null, tun, sekunden: Math.min(600, Math.max(5, Number(w.sekunden) || 30)), repo, kennung: String(w.kennung || ''), pr: Number(w.pr) || 0, sha: String(w.sha || '') } }];` } } });
const weg = switchCase({ version: 3.2, config: { name: 'Wie weiter?', position: [2200, 200], parameters: { rules: { values: [
  { renameOutput: true, outputKey: 'weiter', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ leftValue: expr('{{ $json.tun }}'), rightValue: 'weiter', operator: { type: 'string', operation: 'equals' } }] } },
  { renameOutput: true, outputKey: 'warten', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'or', conditions: [{ leftValue: expr('{{ $json.tun }}'), rightValue: 'warten', operator: { type: 'string', operation: 'equals' } }, { leftValue: expr('{{ $json.tun }}'), rightValue: 'github', operator: { type: 'string', operation: 'equals' } }] } },
  { renameOutput: true, outputKey: 'zusammenführen', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ leftValue: expr('{{ $json.tun }}'), rightValue: 'merge', operator: { type: 'string', operation: 'equals' } }] } },
] }, options: {} } } });
const zusammen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Freigegebenen Stand zusammenführen', position: [2420, 420], parameters: { method: 'PUT', url: expr('https://api.github.com/repos/{{ $json.repo }}/pulls/{{ $json.pr }}/merge'), authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi', sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify({ sha: $json.sha, merge_method: "merge" }) }}'), options: { timeout: 30000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: { githubApi: newCredential('GitHub account', '9vy9mFh7zT7EV7Iu') } } });
const danach = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Nach dem Zusammenführen', position: [2640, 420], parameters: { jsCode: `// Ob es geklappt hat, liest der nächste Schritt frisch von GitHub. Hier wird nichts als Erfolg gewertet.
return [{ json: $('Antwort lesen').last().json }];` } } });
const warten = node({ type: 'n8n-nodes-base.wait', version: 1.1, config: { name: 'Warten', position: [2860, 200], parameters: { resume: 'timeInterval', amount: expr('{{ $json.sekunden }}'), unit: 'seconds' } } });
const github = ifElse({ version: 2.2, config: { name: 'GitHub ansehen?', position: [3080, 200], parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ leftValue: expr('{{ $json.tun !== "warten" }}'), rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} } } });
const liste = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Pull Requests lesen', position: [3300, 100], retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, parameters: { url: expr('https://api.github.com/repos/{{ $json.repo }}/pulls?state=all&sort=created&direction=desc&per_page=50'), authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi', options: { timeout: 30000, response: { response: { fullResponse: true } } } }, credentials: { githubApi: newCredential('GitHub account', '9vy9mFh7zT7EV7Iu') } } });
const finden = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Pull Request finden', position: [3520, 100], parameters: { jsCode: `const { ereignis, auftrag, runde, repo, kennung } = $('Warten').last().json;
const alle = Array.isArray($input.first().json.body) ? $input.first().json.body : [];
const p = alle.find((x) => String(x.title).startsWith('[' + kennung + ']'));
const github = p ? { nr: p.number, url: p.html_url, sha: p.head.sha, titel: p.title.slice(0, 200), erstellt: p.created_at, eigen: Boolean(p.head.repo && p.head.repo.full_name === p.base.repo.full_name), zusammengefuehrt: Boolean(p.merged_at), geschlossen: p.state === 'closed' && !p.merged_at, pruefungen: 'laeuft' } : null;
return [{ json: { ereignis, auftrag, runde, repo, github } }];` } } });
const da = ifElse({ version: 2.2, config: { name: 'Offener Pull Request da?', position: [3740, 100], parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ leftValue: expr('{{ Boolean($json.github) && !$json.github.zusammengefuehrt && !$json.github.geschlossen }}'), rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} } } });
const laeufe = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'Prüfungen lesen', position: [3960, 0], retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, parameters: { url: expr('https://api.github.com/repos/{{ $json.repo }}/commits/{{ $json.github.sha }}/check-runs?per_page=100'), authentication: 'predefinedCredentialType', nodeCredentialType: 'githubApi', options: { timeout: 30000, response: { response: { fullResponse: true } } } }, credentials: { githubApi: newCredential('GitHub account', '9vy9mFh7zT7EV7Iu') } } });
const bewerten = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Prüfungen bewerten', position: [4180, 0], parameters: { jsCode: `// Grün nur, wenn mindestens eine Prüfung lief und jede fertig und erfolgreich ist.
const runs = $input.first().json.body.check_runs || [];
const s = $('Pull Request finden').last().json;
const gut = ['success', 'neutral', 'skipped'];
const rot = runs.some((r) => r.status === 'completed' && !gut.includes(r.conclusion));
const gruen = runs.some((r) => r.conclusion === 'success') && runs.every((r) => r.status === 'completed' && gut.includes(r.conclusion));
return [{ json: { ...s, github: { ...s.github, pruefungen: rot ? 'rot' : gruen ? 'gruen' : 'laeuft' } } }];` } } });

export default workflow('ki-copilot-ablauf', 'KI-Copilot Ablauf', { settings: { executionOrder: 'v1', timezone: 'Europe/Berlin', errorWorkflow: 'Z3azG3FAWCN44vgQ' } })
  .add(eingang)
  .to(pruefen)
  .to(signatur)
  .to(echt.onTrue(angenommen.to(start.to(anfragen))).onFalse(abgelehnt))
  .add(anfragen)
  .to(unterschreiben)
  .to(panel)
  .to(lesen)
  .to(weg.onCase(0, anfragen).onCase(1, warten).onCase(2, zusammen.to(danach.to(warten))))
  .add(warten)
  .to(github.onTrue(liste.to(finden)).onFalse(anfragen))
  .add(finden)
  .to(da.onTrue(laeufe.to(bewerten.to(anfragen))).onFalse(anfragen));
