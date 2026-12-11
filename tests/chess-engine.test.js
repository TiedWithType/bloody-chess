import test from 'node:test';
import assert from 'node:assert/strict';
import * as engine from '../src/chess/engine.ts';

test('pozycja startowa ma 20 legalnych ruchów', () => {
    const position = engine.createInitialPosition();
  assert.equal(engine.generateLegalMoves(position).length, 20);
});

test('wykonanie ruchu zmienia stronę na przeciwnika', () => {
    const position = engine.createInitialPosition();
  const move = engine.generateLegalMoves(position)[0];
  const nextPosition = engine.applyMove(position, move);
  assert.equal(nextPosition.turn, 'b');
  assert.equal(position.turn, 'w'); // oryginalna pozycja nie jest mutowana
});

test('komputer wybiera ruch z listy legalnych ruchów', () => {
    const position = engine.createInitialPosition();
  const legalMoves = engine.generateLegalMoves(position);
  const computerMove = engine.chooseComputerMove(position, 2);
  assert.ok(legalMoves.some(move => move.from === computerMove.from && move.to === computerMove.to));
});

test('każdy poziom trudności wybiera legalny ruch', async () => {
  const { LEVELS, chooseComputerMove, createInitialPosition, generateLegalMoves } = await import('../src/chess/engine.ts');
  const position = createInitialPosition();
  const legal = generateLegalMoves(position).map(m => `${m.from}-${m.to}`);
  for (const level of ['easy', 'normal', 'hard']) {
    const move = chooseComputerMove(position, { ...LEVELS[level], timeBudget: 0 });
    assert.ok(legal.includes(`${move.from}-${move.to}`), level);
  }
});
