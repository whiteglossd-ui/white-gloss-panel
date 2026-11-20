import test from 'node:test';
import assert from 'node:assert/strict';
import { ANBINDUNGS_ARTEN, ladeAnbindungen, panelAdresse, pruefeAnbindung, zielErlaubt } from './anbindungen/registry.mjs';

const buchung = () => ({
  id: 'buchung',
  titel: 'Online-Buchung',
  beschreibung: 'Vom Wunsch bis zur Bestaetigung.',
  art: 'buchung',
  schritte: [
    { id: 'leistung', titel: 'Leistung waehlen', beschreibung: 'Paket festlegen.' },
    { id: 'termin', titel: 'Termin waehlen', beschreibung: 'Zeitpunkt aussuchen.', ziel: '/termine' },
  ],
});

test('bekannte Anbindungsarten sind dokumentiert', () => {
  assert.deepEqual([...ANBINDUNGS_ARTEN].sort(), ['buchung', 'externer-link', 'panel-seite']);
});

test('gueltige Anbindungen laden, Buchungsschritte bleiben in Reihenfolge', () => {
  const liste = ladeAnbindungen({ anbindungen: [buchung(),
    { id: 'anfahrt', titel: 'Anfahrt', beschreibung: 'Route planen.', art: 'externer-link', ziel: 'https://example.org/anfahrt' }] });
  assert.equal(liste.length, 2);
  assert.deepEqual(liste[0].schritte.map(schritt => schritt.id), ['leistung', 'termin']);
  assert.equal(liste[0].schritte[0].ziel, undefined);
  assert.equal(liste[0].schritte[1].ziel, '/termine');
});

test('fehlende Anbindungen ergeben eine leere Liste', () => {
  assert.deepEqual(ladeAnbindungen({}), []);
  assert.deepEqual(ladeAnbindungen(undefined), []);
});

test('unbekannte Art, doppelte Kennungen und leere Ablaeufe werden abgelehnt', () => {
  assert.throws(() => pruefeAnbindung({ ...buchung(), art: 'zauberei' }), /Art/);
  assert.throws(() => ladeAnbindungen({ anbindungen: [buchung(), buchung()] }), /doppelt/);
  assert.throws(() => pruefeAnbindung({ ...buchung(), schritte: [] }), /Schritte/);
  assert.throws(() => pruefeAnbindung({ ...buchung(), schritte: [
    { id: 'gleich', titel: 'Eins' }, { id: 'gleich', titel: 'Zwei' }] }), /doppelt/);
});

test('unsichere Ziele werden abgelehnt, erlaubte angenommen', () => {
  for (const ziel of ['javascript:alert(1)', 'http://example.org', 'https://admin:geheim@example.org',
    'tel:+49 30 123456', '/pfad mit leerzeichen', '/..', '/termine\\heute', 'tone:123', '']) {
    assert.equal(zielErlaubt(ziel, { extern: true }), false, ziel);
  }
  assert.equal(zielErlaubt('/termine'), true);
  assert.equal(zielErlaubt('/termine', { extern: true }), true);
  assert.equal(zielErlaubt('https://example.org/anfahrt', { extern: true }), true);
  assert.equal(zielErlaubt('tel:+4930123456', { extern: true }), true);
  assert.equal(zielErlaubt('mailto:werkstatt@example.org', { extern: true }), true);
  assert.equal(zielErlaubt('https://example.org/anfahrt'), false);
  assert.throws(() => pruefeAnbindung(
    { id: 'seite', titel: 'Seite', beschreibung: 'Text.', art: 'panel-seite', ziel: 'https://example.org' }), /Panel-Pfad/);
});

test('Panel-Adressen werden aus Panel-URL und Pfad gebaut', () => {
  assert.equal(panelAdresse('https://panel.white-gloss.de/', '/termine'), 'https://panel.white-gloss.de/termine');
});
