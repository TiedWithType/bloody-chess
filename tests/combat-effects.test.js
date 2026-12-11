import test from 'node:test';
import assert from 'node:assert/strict';
import { Skin } from '../src/skins/Skin.ts';

class TestSkin extends Skin {
  techniques = ['a', 'b', 'c', 'd', 'e'];
}

test('każde starcie losuje dwie albo trzy różne techniki skórki', () => {
  const skin = new TestSkin({});
  for (let index = 0; index < 100; index++) {
    const combo = skin.pickTechniques();
    assert.ok(combo.length >= 2 && combo.length <= 3);
    assert.equal(new Set(combo).size, combo.length);
    assert.ok(combo.every(name => skin.techniques.includes(name)));
  }
});

test('kolejna kombinacja nie powtarza identycznej sekwencji', () => {
  const skin = new TestSkin({});
  const first = skin.pickTechniques(null, null, () => 0.2).join('|');
  const second = skin.pickTechniques(null, null, () => 0.2).join('|');
  assert.notEqual(second, first);
});
