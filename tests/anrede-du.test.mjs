import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// Lars, 23.12.2026: Das Kundenportal spricht Kunden mit „du“ an. Dazu gehören die Seiten, die Meldungen
// und die automatischen E-Mails mit Zugang zum Portal. Wer hier „Sie“ einbaut, mischt die Anrede.
const DATEIEN=['public/kunde.js','public/kunde.html','public/kunde-chat.js','public/chat.html','public/chat-ui.js','public/customer-auth.js','public/auth.js',
  'public/offer.js','public/document.js','public/book.js','public/vor-ort.js','public/invoice-page.js','public/chat-inbox.js',
  'server/portal.mjs','server/portal-access.mjs','server/customer-auth.mjs','server/auth.mjs','server/website-receipts.mjs','server/business-portal.mjs',
  'server/chat.mjs','server/withdrawal.mjs','server/providers.mjs','server/protocol-mail.mjs','server/review-mail.mjs','server/qonto-billing.mjs',
  'server/ai/customer-notices.mjs','server/mira/skills/booking.mjs','server/mira/skills/proactive.mjs'];
const FORMELL=/(?:^|[^A-Za-zÄÖÜäöüß]|\\n)(?:Ihr(?:e[nmrs]?)?|Ihnen|Sie)(?![A-Za-zÄÖÜäöüß])/;
const ohneKommentare=text=>text.split('\n').filter(line=>!/^\s*(?:\/\/|\/?\*)/.test(line));
test('Kundenportal: keine Datei spricht Kunden mit „Sie“ an',()=>{
  const treffer=DATEIEN.flatMap(name=>ohneKommentare(readFileSync(new URL('../'+name,import.meta.url),'utf8')).filter(line=>FORMELL.test(line)).map(line=>name+': '+line.match(new RegExp('.{0,40}'+FORMELL.source+'.{0,40}'))?.[0]));
  assert.deepEqual(treffer,[]);
});
test('Kundenportal: die Prüfung erkennt „Sie“ auch direkt nach einem Zeilenumbruch',()=>{
  for(const text of ["'Bitte prüfen Sie'","'Hallo,\\n\\nIhr Angebot'","'>Ihre Daten'","'mit Ihnen'"])assert.match(text,FORMELL);
  for(const text of ["'Bitte prüfe deine Angaben'","'wir prüfen sie'","'Du siehst'"])assert.doesNotMatch(text,FORMELL);
});
