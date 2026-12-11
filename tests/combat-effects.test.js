import test from 'node:test';
import assert from 'node:assert/strict';
import { COMBAT_TECHNIQUES, selectRandomTechniques } from '../js/game/CombatEffects.js';

test('każde starcie losuje dwie albo trzy różne techniki', () => {
  for (let index = 0; index < 100; index++) {
    const result = selectRandomTechniques();
    assert.ok(result.techniques.length >= 2 && result.techniques.length <= 3);
    assert.equal(new Set(result.techniques).size, result.techniques.length);
    assert.ok(result.techniques.every(name => COMBAT_TECHNIQUES.includes(name)));
  }
});

test('kolejna kombinacja nie powtarza identycznej sekwencji', () => {
  const first = selectRandomTechniques(() => 0.2);
  const second = selectRandomTechniques(() => 0.2, first.key);
  assert.notEqual(second.key, first.key);
});
