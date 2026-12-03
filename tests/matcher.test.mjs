import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, isCorrect } from '../app/matcher.js';

const dard = { rom: 'Dast-e shomaa dard nakone.', traps: [{ wrong: 'dars', why: 'dard vs dars' }] };
const kh = { rom: 'khoshmaze', accept: ['khoshmaze-s'] };
const fam = {
  rom: 'Haal-e khaanevaade-ye shomaa chetore?',
  traps: [
    { wrong: 'khaanevaadeshomaa', why: 'missing link' },
    { wrong: 'shomaachetorin', why: 'chetorin vs chetore' },
  ],
};

test('exact answer, spacing and hyphens ignored', () => {
  assert.equal(evaluate('dast-e shomaa dard nakone', dard).result, 'exact');
  assert.ok(isCorrect(evaluate('Dast e shomaa dard nakone!', dard)));
});

test('real word errors from the Mistake Log are never accepted', () => {
  const r = evaluate('dast-e shomaa dars nakone', dard);
  assert.equal(r.result, 'trap');
  assert.ok(!isCorrect(r));
});

test('spelling variants are accepted with a note, not marked wrong', () => {
  assert.equal(evaluate('koshmaze', kh).result, 'variant'); // k for kh
  assert.equal(evaluate('khoshmaaze', kh).result, 'variant'); // long aa
  assert.equal(evaluate('khoshmaze-s', kh).result, 'exact');
  assert.equal(evaluate('bale', { rom: 'baleh' }).result, 'exact');
});

test('missing link and chetorin-for-things are caught', () => {
  assert.equal(evaluate('haal-e khaanevaade-ye shomaa chetore', fam).result, 'exact');
  assert.equal(evaluate('haal-e khaanevaade shomaa chetore', fam).result, 'trap');
  assert.equal(evaluate('haal-e khaanevaade-ye shomaa chetorin', fam).result, 'trap');
});

test('typos are near-misses and not accepted; nonsense is wrong', () => {
  assert.equal(evaluate('khoshmze', kh).result, 'near');
  assert.ok(!isCorrect(evaluate('khoshmze', kh)));
  assert.equal(evaluate('salaam', kh).result, 'wrong');
  assert.equal(evaluate('', kh).result, 'wrong');
});
