import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessEngine } from '../js/chess/ChessEngine.js';

test('pozycja startowa ma 20 legalnych ruchów', () => {
  const chess = new ChessEngine();
  const position = chess.createInitialPosition();
  assert.equal(chess.calculateLegalMoves(position).length, 20);
});

test('wykonanie ruchu zmienia stronę na przeciwnika', () => {
  const chess = new ChessEngine();
  const position = chess.createInitialPosition();
  const move = chess.calculateLegalMoves(position)[0];
  const nextPosition = chess.applyMove(position, move);
  assert.equal(nextPosition.turn, 'b');
  assert.equal(position.turn, 'w'); // oryginalna pozycja nie jest mutowana
});

test('komputer wybiera ruch z listy legalnych ruchów', () => {
  const chess = new ChessEngine();
  const position = chess.createInitialPosition();
  const legalMoves = chess.calculateLegalMoves(position);
  const computerMove = chess.chooseComputerMove(position, 2);
  assert.ok(legalMoves.some(move => move.from === computerMove.from && move.to === computerMove.to));
});

test('każdy poziom trudności wybiera legalny ruch', async () => {
  const { LEVELS, chooseComputerMove, createInitialPosition, generateLegalMoves } = await import('../js/chess-engine.js');
  const position = createInitialPosition();
  const legal = generateLegalMoves(position).map(m => `${m.from}-${m.to}`);
  for (const level of ['easy', 'normal', 'hard']) {
    const move = chooseComputerMove(position, { ...LEVELS[level], timeBudget: 0 });
    assert.ok(legal.includes(`${move.from}-${move.to}`), level);
  }
});
