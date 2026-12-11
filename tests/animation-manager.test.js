import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationManager } from '../src/animation/AnimationManager.ts';

test('AnimationManager kończy animację i usuwa ją z kolejki', async () => {
  const sound = { step() {}, thud() {} };
  const animations = new AnimationManager(sound);
  const object = { value: 0 };
  const completed = animations.animateProperty(object, 'value', 12, 1, progress => progress);
  animations.update(0.5);
  animations.update(0.5);
  await completed;
  assert.equal(object.value, 12);
  object.value = 3;
  animations.update(0.5); // zakończona animacja nie działa dalej
  assert.equal(object.value, 3);
});
