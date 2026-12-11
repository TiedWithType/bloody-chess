import test from 'node:test';
import assert from 'node:assert/strict';
import * as engine from '../src/chess/engine.ts';

function fromFen(fen) {
  const [placement, turn, castling, ep] = fen.split(' ');
  const b = Array(64).fill(null);
  placement.split('/').forEach((row, i) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) f += +ch; else b[(7 - i) * 8 + f++] = ch; } });
  const cr = { K: 0, Q: 0, k: 0, q: 0 };
  for (const ch of castling) if (ch !== '-') cr[ch] = 1;
  return { b, turn, cr, ep: ep === '-' ? -1 : (ep.charCodeAt(0) - 97) + (+ep[1] - 1) * 8, half: 0 };
}
const perft = (s, d) => d ? engine.generateLegalMoves(s).reduce((n, m) => n + perft(engine.applyMove(s, m), d - 1), 0) : 1;

// Wartości referencyjne z chessprogramming.org — łapią błędy roszady, bicia w przelocie i promocji.
test('perft: pozycja startowa', () => assert.equal(perft(engine.createInitialPosition(), 3), 8902));
test('perft: Kiwipete', () => assert.equal(perft(fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -'), 3), 97862));
test('perft: pozycja 3 (en passant, szach odkryty)', () => assert.equal(perft(fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -'), 4), 43238));
test('perft: pozycja 4 (wszystkie promocje)', () => assert.equal(perft(fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -'), 3), 9467));

test('promocja generuje cztery figury do wyboru', () => {
  const moves = engine.generateLegalMoves(fromFen('8/P6k/8/8/8/8/8/K7 w - -')).filter(m => m.promo);
  assert.deepEqual(moves.map(m => m.promo).sort(), ['b', 'n', 'q', 'r']);
  assert.equal(engine.applyMove(fromFen('8/P6k/8/8/8/8/8/K7 w - -'), moves.find(m => m.promo === 'n')).b[56], 'N');
});

test('brak materiału do mata', () => {
  assert.ok(engine.isInsufficientMaterial(fromFen('8/8/4k3/8/8/2K5/8/8 w - -').b));
  assert.ok(engine.isInsufficientMaterial(fromFen('8/8/4k3/8/8/2KN4/8/8 w - -').b));
  assert.ok(engine.isInsufficientMaterial(fromFen('8/8/4kb2/8/3B4/2K5/8/8 w - -').b)); // f6 i d4: pola tego samego koloru
  assert.ok(!engine.isInsufficientMaterial(fromFen('8/8/4kb2/8/8/2KB4/8/8 w - -').b)); // f6 i d3: różne kolory
  assert.ok(!engine.isInsufficientMaterial(fromFen('8/8/4k3/8/8/2KR4/8/8 w - -').b));
});

test('powtórzenie pozycji daje ten sam klucz', () => {
  let s = engine.createInitialPosition();
  const start = engine.positionKey(s);
  for (const [f, t] of [[6, 21], [62, 45], [21, 6], [45, 62]]) s = engine.applyMove(s, engine.generateLegalMoves(s).find(m => m.from === f && m.to === t));
  assert.equal(engine.positionKey(s), start);
});

test('klucz pozycji pomija pole en passant, gdy bicie w przelocie jest niemożliwe', () => {
  let s = engine.createInitialPosition();
  s = engine.applyMove(s, engine.generateLegalMoves(s).find(m => m.from === 12 && m.to === 28)); // e2–e4
  assert.equal(s.ep, 20);
  assert.ok(engine.positionKey(s).endsWith('-1'));
});
