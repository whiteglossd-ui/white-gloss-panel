import test from 'node:test';
import assert from 'node:assert/strict';
import {destination, panelUrl} from './navigation.mjs';
import {calculateDilution} from '../public/dilution.js';

test('panel origin stays inside and external links use a system handler', () => {
  assert.equal(destination(panelUrl + 'vor-ort'), 'panel');
  assert.equal(destination('https://panel.white-gloss.de.example.org'), 'external');
  assert.equal(destination('mailto:kontakt@example.org'), 'external');
  for (const url of ['http://panel.white-gloss.de','file:///test','javascript:void(0)','intent://test','bad','https://admin@panel.white-gloss.de']) {
    assert.equal(destination(url), 'block');
  }
});

test('offline calculator uses the panel ratio including the concentrate part', () => {
  assert.deepEqual(calculateDilution({waterParts:'10', total:'1100', unit:'ml'}), {concentrateMl:100,waterMl:1000,totalMl:1100});
  assert.throws(() => calculateDilution({waterParts:'', total:'1',unit:'ml'}), RangeError);
});
