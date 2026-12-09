// Communication Center in Dunkel und Hell: Kontrast jedes Textes, Mail-Rahmen, Editor und KI-Dialog.
// Nur auf dem Linux-GitHub-Runner. Messwerte stehen als Diagnosezeilen "MAILDESIGN ..." im Testprotokoll.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserFixture, origin, customer, owner} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';

const plain = subject => Buffer.from(`From: Erika Muster <${customer}>\r\nTo: ${owner}\r\nCc: partner@example.invalid\r\nSubject: ${subject}\r\nMessage-ID: <${randomUUID()}@example.invalid>\r\nDate: Sat, 17 Oct 2026 10:00:00 +0200\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nGuten Tag, wann passt der Termin für die Politur?\r\n\r\nViele Grüße\r\nErika`);
const rich = Buffer.from(`From: Newsletter <news@example.invalid>\r\nTo: ${owner}\r\nSubject: Sommeraktion Newsletter\r\nMessage-ID: <${randomUUID()}@example.invalid>\r\nDate: Fri, 16 Oct 2026 08:00:00 +0200\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><head><style>.hero{padding:24px;background:#eef3f7;font-size:22px}table td{padding:8px}</style></head><body><div class="hero">Sommeraktion</div><table><tr><td>Politur</td><td>ab 99 €</td></tr></table><p>Ein langer Absatz mit Inhalt.</p><a href="https://shop.example.invalid/">Zum Shop</a></body></html>\r\n`);
// Mail ohne eigene Farben: erbt Schrift- und Hintergrundfarbe der Anzeige.
const bare = Buffer.from(`From: Werkstatt <werkstatt@example.invalid>\r\nTo: ${owner}\r\nSubject: Kurzmitteilung\r\nMessage-ID: <${randomUUID()}@example.invalid>\r\nDate: Thu, 15 Oct 2026 09:00:00 +0200\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hallo, Ihr Fahrzeug ist fertig.</p><ul><li>Lack gereinigt</li><li>Innenraum gesaugt</li></ul>\r\n`);

// Misst den Kontrast jedes sichtbaren Textes unterhalb von `root` gegen seinen tatsächlichen Hintergrund.
async function contrastReport(page, root) {
  return page.evaluate(root => {
    const parse = c => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ground = el => { for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.5) return c; } return [255, 255, 255]; };
    const bad = [];
    let checked = 0;
    for (const el of document.querySelector(root)?.querySelectorAll('*') ?? []) {
      if (el.tagName === 'IFRAME' || el.closest('iframe')) continue;
      const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (!own) continue;
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      if (!r.width || !r.height || s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) continue;
      const fg = parse(s.color), bg = ground(el), [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x), ratio = (hi + 0.05) / (lo + 0.05);
      checked++;
      if (ratio < 4.5) bad.push({r: Math.round(ratio * 100) / 100, el: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''), t: el.textContent.trim().slice(0, 20)});
    }
    return {checked, bad: bad.sort((a, b) => a.r - b.r).slice(0, 14)};
  }, root);
}
async function noOverflow(page, label) { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ' has no horizontal overflow'); }

for (const scheme of ['dark', 'light']) for (const viewport of [{width: 1366, height: 800}, {width: 390, height: 844}]) {
  test(`mail views ${scheme} ${viewport.width}px are readable`, async t => {
    const f = await browserFixture(t, {viewport, colorScheme: scheme}), {page} = f, tag = `${scheme}-${viewport.width}`, log = (step, data) => t.diagnostic('MAILDESIGN ' + tag + ' ' + step + ' ' + JSON.stringify(data));
    await page.addInitScript(() => { try { localStorage.setItem('wg-cc-images', 'off'); } catch { /* optional */ } });
    page.setDefaultTimeout(10000);
    await f.seedOrder({status:'In Arbeit'});
    await ingestMessage(f.env, plain('Frage zur Politur'), {folder: 'INBOX', uid: 1, uidValidity: 'visual'});
    await ingestMessage(f.env, rich, {folder: 'INBOX', uid: 2, uidValidity: 'visual'});
    await ingestMessage(f.env, bare, {folder: 'INBOX', uid: 3, uidValidity: 'visual'});
    await page.goto(origin); await page.locator('#content h1').first().waitFor();
    await page.evaluate(async owner => { const response = await fetch('/api/mailbox/settings', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({email: owner, displayName: 'White Gloss', imapHost: 'imap.example.invalid', imapPort: 993, imapSecure: true, smtpHost: 'smtp.example.invalid', smtpPort: 465, smtpSecure: true, username: owner, password: 'synthetic-browser-secret'})}); if (!response.ok) throw Error(await response.text()); }, owner);
    await page.goto(origin + '/#mailbox'); await page.locator('.cc-head h1').waitFor(); await page.locator('.cc-head h1').waitFor();
    if(!await page.locator('.cc-rail [data-cc-section="home"]').isVisible())await page.locator('[data-cc-rail]').click();
    await page.locator('.cc-rail [data-cc-section="home"]').click();await page.locator('.cc-kpi').first().waitFor();
    const problems = [];
    const check = async (step, root) => { const report = await contrastReport(page, root); log(step, report); for (const item of report.bad) if (item.r < 3) problems.push(`${step}: ${item.el} "${item.t}" ${item.r}`); };

    await check('home', '.cc'); await noOverflow(page, 'home'); await f.screenshot('visual-mail-home-' + tag, {fullPage: false});
    if (viewport.width < 1400 && !(await page.locator('.cc').evaluate(el => el.classList.contains('cc-rail-open')))) await page.locator('[data-cc-rail]').click();
    await check('rail', '.cc'); await page.locator('.cc-rail [data-mail-folder="INBOX"]').click(); await page.locator('.cc-row[data-mail-open]').nth(2).waitFor();
    await check('list', '.cc'); await noOverflow(page, 'list'); await f.screenshot('visual-mail-list-' + tag, {fullPage: false});

    for (const subject of ['Sommeraktion', 'Kurzmitteilung']) {
      await page.locator('.cc-row', {hasText: subject}).click();
      const frame = page.frameLocator('[data-mail-frame]'); await frame.locator('p, .hero').first().waitFor();
      if(subject==='Sommeraktion')assert.equal(await page.locator('.cc-crm').count(),0,'unrelated mail has no empty customer panel');
      const inner = await frame.locator('body').evaluate(body => {
        const parse = c => (c.match(/[\d.]+/g) ?? []).map(Number), lum = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const fg = parse(getComputedStyle(body).color), bg = parse(getComputedStyle(body.ownerDocument.documentElement).backgroundColor), [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
        return {ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100, fg: getComputedStyle(body).color, bg: getComputedStyle(body.ownerDocument.documentElement).backgroundColor, font: getComputedStyle(body).fontSize + ' ' + getComputedStyle(body).fontFamily.slice(0, 24)};
      });
      log('frame ' + subject, inner); if (inner.ratio < 7) problems.push(`frame ${subject}: mail text ${inner.ratio}`);
      await check('reader ' + subject, '.cc'); await noOverflow(page, 'reader ' + subject);
      await f.screenshot('visual-mail-reader-' + subject + '-' + tag, {fullPage: false});
      if (viewport.width < 1000) { await page.locator('.cc-back').click(); await page.locator('.cc-list').waitFor({state: 'visible'}); }
    }

    await page.locator('.cc-row', {hasText: 'Frage zur Politur'}).click(); await page.locator('.cc-crm').waitFor();
    const bodyBox=await page.locator('.cc-bubble.expanded .cc-body').boundingBox();
    const crmBox=await page.locator('.cc-crm').boundingBox();
    assert.ok(bodyBox && crmBox && crmBox.y <= bodyBox.y, 'the context strip is above the selected message');
    assert.equal(await page.locator('.cc-crm').getAttribute('open'),null,'context stays collapsed in the two-pane layout');
    if(viewport.width < 1000)assert.ok(bodyBox.y >= 0 && bodyBox.y < viewport.height-64, 'opened message starts inside the mobile viewport');
    await check('reader plain', '.cc'); await f.screenshot('visual-mail-plain-' + tag, {fullPage: false});
    await page.locator('[data-mail-reply-all]').click(); const compose = page.locator('#mailbox-compose'); await compose.waitFor();
    await compose.locator('[data-compose-editor]').click(); await page.keyboard.type('Gerne am Freitag, bite um Bestätigung.');
    await check('compose', '#mailbox-compose'); await f.screenshot('visual-mail-compose-' + tag, {fullPage: false});
    const ai = compose.locator('[data-assistant-start]');
    assert.equal(await ai.isVisible(), false, 'AI correction stays out of the writing area until requested');
    await compose.locator('[data-compose-assistant] > summary').click();
    assert.ok(await ai.isVisible(), 'opening text tools reveals the correction action'); log('ai-button', {text: (await ai.textContent()).trim(), disabled: await ai.isDisabled()});
    await ai.click();
    await compose.locator('[data-assistant-message].error').waitFor();
    assert.equal(await page.locator('dialog.assistant-confirm').count(),0);
    await check('ai-feedback', '#mailbox-compose');await f.screenshot('visual-mail-ai-'+tag,{fullPage:false});
    assert.deepEqual(problems, [], 'texts below 3:1 contrast');
    assert.deepEqual(f.errors, []);
  });
}

// Zusätzliche geringe Höhe: Kopf und Versand bleiben erreichbar, auch wenn
// Empfänger, Anhänge und ein echter synthetischer KI-Vorschlag viel Platz brauchen.
for (const viewport of [{width: 320, height: 480}, {width: 390, height: 480}]) {
  test(`mail compose remains usable with a long correction at ${viewport.width}x${viewport.height}`, async t => {
    const f = await browserFixture(t, {viewport, colorScheme: viewport.width === 320 ? 'light' : 'dark'}), {page, env} = f;
    page.setDefaultTimeout(10000);
    const analyses = [], correctedText = Array.from({length: 28}, (_, index) => `Absatz ${index + 1}: Vielen Dank für Ihre Nachricht. Wir stimmen die weiteren Schritte persönlich mit Ihnen ab.`).join('\n\n');
    let sends = 0;
    env.MAILBOX_ADAPTERS = {async verifySmtp(){}, async sendMail(){sends++; throw Error('Unexpected SMTP send during the visual composer check.');}};
    env.ASSISTANT_ADAPTERS = {async check(){}, async analyze(_config, payload){analyses.push(payload); return {id: 'visual-compose-correction', status: 'completed', output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify({correctedText, changes: ['Schreibweise verbessert.'], note: 'Synthetischer Prüfvorschlag.'})}]}]};}};
    const order = await f.seedOrder();
    await page.goto(origin); await page.locator('#content h1').first().waitFor();
    await page.evaluate(async owner => {
      const post = async (path, body) => {const response = await fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}); if (!response.ok) throw Error(await response.text());};
      await post('/api/mailbox/settings', {email: owner, displayName: 'White Gloss', imapHost: 'imap.example.invalid', imapPort: 993, imapSecure: true, smtpHost: 'smtp.example.invalid', smtpPort: 465, smtpSecure: true, username: owner, password: 'synthetic-browser-secret'});
      await post('/api/mailbox/check', {kind: 'smtp'});
      await post('/api/assistant/settings', {apiKey: 'synthetic-browser-key', model: 'synthetic-model', dataApproved: true});
      await post('/api/assistant/check', {});
    }, owner);
    await page.goto(origin + '/#mailbox'); await page.locator('.cc-head h1').waitFor();
    if(!await page.locator('.cc-rail [data-cc-section="home"]').isVisible())await page.locator('[data-cc-rail]').click();
    await page.locator('.cc-rail [data-cc-section="home"]').click();await page.locator('.cc-kpi').first().waitFor();
    if (!await page.locator('[data-mail-compose]').isVisible()) await page.locator('[data-cc-rail]').click();
    await page.locator('[data-mail-compose]').click();
    const compose = page.locator('#mailbox-compose'), editor = compose.locator('[data-compose-editor]'), tools = compose.locator('[data-compose-assistant]');
    const controlsFit = async step => {
      for (const selector of ['.cc-compose-head', '.cc-compose-foot', '[data-mail-save-draft]', 'button[type="submit"]']) {
        const rect = await compose.locator(selector).evaluate(element => {const r = element.getBoundingClientRect(); return {left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, viewportWidth: innerWidth, viewportHeight: innerHeight};});
        assert.ok(rect.width > 0 && rect.height > 0 && rect.left >= -1 && rect.right <= rect.viewportWidth + 1 && rect.top >= -1 && rect.bottom <= rect.viewportHeight + 1, `${step}: ${selector} remains within the viewport ${JSON.stringify(rect)}`);
      }
      await noOverflow(page, step);
    };
    assert.equal(await tools.getAttribute('open'), null, 'text tools start collapsed');
    await compose.locator('[name="to"]').fill(customer);
    await compose.locator('[name="orderId"]').selectOption(order.id);
    await compose.locator('[name="subject"]').fill('Synthetischer Entwurf zur Prüfung');
    await editor.fill('Vielen Dank für ihre Nachicht.');
    const photoPicker = compose.locator('[data-compose-photos]');
    assert.match(await photoPicker.getAttribute('accept'), /image\/heic/);
    assert.match(await compose.locator('[data-compose-file]').getAttribute('accept'), /\.docx/);
    await photoPicker.setInputFiles({name: 'Testfoto.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGN8AAAAASUVORK5CYII=', 'base64')});
    const photo = compose.locator('.cc-attach-chip:not(.pending)').filter({hasText: 'Testfoto.png'});
    await photo.locator('[data-compose-remove]').click();
    await photo.waitFor({state: 'detached'});
    await compose.locator('[data-compose-file]').setInputFiles({name: 'Synthetischer-Anhang.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nSynthetic attachment for UI testing only.\n%%EOF')});
    await compose.locator('.cc-attach-chip:not(.pending)').waitFor();
    await compose.locator('[data-compose-show="cc"]').click(); await compose.locator('[name="cc"]').fill('partner@example.invalid');
    await compose.locator('[data-compose-show="bcc"]').click(); await compose.locator('[name="bcc"]').fill('archiv@example.invalid');
    assert.equal(await compose.locator('[name="orderId"]').inputValue(), order.id, 'recipient options preserve the selected order');
    assert.equal(await compose.locator('[name="cc"]').inputValue(), 'partner@example.invalid');
    assert.match(await editor.textContent(), /Nachicht/);
    assert.match(await compose.locator('.cc-attach-chip').textContent(), /Synthetischer-Anhang\.pdf/);
    await controlsFit('expanded recipients and attachment');

    await tools.locator('summary').click(); assert.equal(analyses.length, 0, 'opening tools does not contact the provider');
    await tools.locator('[data-assistant-start]').click();
    await tools.locator('[data-assistant-apply]').waitFor();
    assert.equal(analyses.length, 1); assert.match(await editor.textContent(), /Nachicht/, 'the long suggestion leaves the draft unchanged until applied');
    await controlsFit('long correction preview');
    const scroll = compose.locator('[data-compose-scroll]');
    assert.ok(await scroll.evaluate(element => element.scrollHeight > element.clientHeight), 'the writing area can scroll instead of clipping its content');
    await scroll.evaluate(element => {element.scrollTop = 0;});
    await controlsFit('writing area scrolled to top');
    await scroll.evaluate(element => {element.scrollTop = element.scrollHeight;});
    assert.ok(await scroll.evaluate(element => element.scrollTop > 0), 'the bottom of the writing area is reachable');
    await controlsFit('writing area scrolled to bottom');
    await f.screenshot('visual-mail-compose-long-correction-' + viewport.width, {fullPage: false});

    await tools.locator('[data-assistant-apply]').click();
    assert.equal(await tools.getAttribute('open'), null, 'applying the correction collapses the tools');
    assert.match(await editor.textContent(), /Absatz 28/);
    assert.equal(await compose.locator('[name="bcc"]').inputValue(), 'archiv@example.invalid');
    await controlsFit('correction applied');
    await compose.locator('[data-mail-save-draft]').click(); await compose.waitFor({state: 'detached'});
    // The mobile composer was opened from the folder drawer. Use its visible
    // Drafts entry before selecting a list row behind the drawer.
    const draftsFolder = page.locator('.cc-rail-open .cc-rail [data-mail-folder="Drafts"]');
    if (await draftsFolder.isVisible()) await draftsFolder.click();
    await page.locator('[data-mail-draft]').click();
    assert.equal(await compose.locator('[name="orderId"]').inputValue(), order.id);
    assert.equal(await compose.locator('[name="cc"]').inputValue(), 'partner@example.invalid');
    assert.equal(await compose.locator('[name="bcc"]').inputValue(), 'archiv@example.invalid');
    assert.match(await editor.textContent(), /Absatz 28/); assert.equal(await compose.locator('.cc-attach-chip').count(), 1);
    await controlsFit('saved draft reopened');
    assert.equal(sends, 0, 'editing, correction and draft save never call SMTP');
    assert.equal(f.requests.some(request => request.path === '/api/mailbox/send'), false);
    assert.deepEqual(f.errors, []);
  });
}
