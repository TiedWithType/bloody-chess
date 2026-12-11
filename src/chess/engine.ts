/**
 * Reguły szachów i komputerowy przeciwnik. Czyste funkcje: dostają pozycję, zwracają nowe dane;
 * nie dotykają DOM ani sceny 3D, więc działają też w wątku AI i w testach.
 *
 * Plansza: 64 pola, indeks = rząd * 8 + kolumna (a1 = 0, h8 = 63).
 * Figura: litera jak w FEN (wielka = białe), null = puste pole.
 */

export type Side = 'w' | 'b';
export type PieceCode = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K' | 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';
export type Board = (PieceCode | null)[];

export interface Position {
  b: Board;
  turn: Side;
  /** prawa roszady: K/Q białe, k/q czarne (1 = dozwolona) */
  cr: { K: number; Q: number; k: number; q: number };
  /** pole, na które można zbić w przelocie, albo -1 */
  ep: number;
  /** półruchy od ostatniego bicia lub ruchu pionem (zasada 50 ruchów) */
  half: number;
}

export interface Move {
  from: number;
  to: number;
  /** figura wykonująca ruch */
  p: PieceCode;
  /** zbita figura (null, gdy bez bicia) */
  cap: PieceCode | null;
  /** pole zbitej figury (różne od `to` przy biciu w przelocie), -1 bez bicia */
  capSq: number;
  promo?: PromotionPiece;
  /** podwójny krok piona */
  dbl?: 1;
  /** bicie w przelocie */
  epc?: 1;
  castle?: 'K' | 'Q';
}

const VALUE: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const KNIGHT_STEPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KING_STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const ROOK_LINES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_LINES = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const QUEEN_LINES = [...ROOK_LINES, ...BISHOP_LINES];
const PROMOTIONS: PromotionPiece[] = ['q', 'r', 'b', 'n'];

export const isWhite = (piece: PieceCode) => piece === piece.toUpperCase();
const onBoard = (file: number, rank: number) => file >= 0 && file < 8 && rank >= 0 && rank < 8;
const forSide = (code: string, white: boolean) => (white ? code.toUpperCase() : code) as PieceCode;

export function createInitialPosition(): Position {
  const b: Board = Array(64).fill(null);
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'.split('/').forEach((row, i) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += Number(ch);
      else b[(7 - i) * 8 + file++] = ch as PieceCode;
    }
  });
  return { b, turn: 'w', cr: { K: 1, Q: 1, k: 1, q: 1 }, ep: -1, half: 0 };
}

/** Czy pole `square` jest atakowane przez stronę `byWhite`. */
export function isSquareAttacked(b: Board, square: number, byWhite: boolean): boolean {
  const file = square & 7, rank = square >> 3;
  const pawnRank = byWhite ? rank - 1 : rank + 1;
  const pawn = forSide('p', byWhite);
  if (pawnRank >= 0 && pawnRank < 8) {
    if (file > 0 && b[pawnRank * 8 + file - 1] === pawn) return true;
    if (file < 7 && b[pawnRank * 8 + file + 1] === pawn) return true;
  }
  const knight = forSide('n', byWhite), king = forSide('k', byWhite);
  const rook = forSide('r', byWhite), bishop = forSide('b', byWhite), queen = forSide('q', byWhite);
  const stepHits = (steps: number[][], piece: PieceCode) => steps.some(([df, dr]) =>
    onBoard(file + df, rank + dr) && b[(rank + dr) * 8 + file + df] === piece);
  if (stepHits(KNIGHT_STEPS, knight) || stepHits(KING_STEPS, king)) return true;
  const lineHits = (lines: number[][], slider: PieceCode) => lines.some(([df, dr]) => {
    for (let x = file + df, y = rank + dr; onBoard(x, y); x += df, y += dr) {
      const piece = b[y * 8 + x];
      if (piece) return piece === slider || piece === queen;
    }
    return false;
  });
  return lineHits(ROOK_LINES, rook) || lineHits(BISHOP_LINES, bishop);
}

/** Ruchy zgodne z ruchem figur, jeszcze bez sprawdzenia, czy nie odsłaniają własnego króla. */
export function generatePseudoLegalMoves(s: Position): Move[] {
  const { b } = s;
  const white = s.turn === 'w';
  const moves: Move[] = [];
  const own = (piece: PieceCode | null) => !!piece && isWhite(piece) === white;
  const enemy = (piece: PieceCode | null) => !!piece && isWhite(piece) !== white;

  for (let from = 0; from < 64; from++) {
    const p = b[from];
    if (!p || !own(p)) continue;
    const type = p.toLowerCase(), file = from & 7, rank = from >> 3;
    const add = (to: number, extra: Partial<Move> = {}) =>
      moves.push({ from, to, p, cap: b[to], capSq: b[to] ? to : -1, ...extra });
    const addPromotions = (to: number) => PROMOTIONS.forEach(promo => add(to, { promo }));

    if (type === 'p') {
      const dir = white ? 1 : -1, next = rank + dir, last = white ? 7 : 0;
      if (next < 0 || next > 7) continue;
      if (!b[next * 8 + file]) {
        if (next === last) addPromotions(next * 8 + file);
        else add(next * 8 + file);
        const jump = rank + 2 * dir;
        if (rank === (white ? 1 : 6) && !b[jump * 8 + file]) add(jump * 8 + file, { dbl: 1 });
      }
      for (const df of [-1, 1]) {
        const x = file + df;
        if (x < 0 || x > 7) continue;
        const to = next * 8 + x;
        if (enemy(b[to])) {
          if (next === last) addPromotions(to);
          else add(to);
        } else if (to === s.ep) {
          add(to, { epc: 1, cap: forSide('p', !white), capSq: rank * 8 + x });
        }
      }
    } else if (type === 'n' || type === 'k') {
      for (const [df, dr] of type === 'n' ? KNIGHT_STEPS : KING_STEPS) {
        if (onBoard(file + df, rank + dr) && !own(b[(rank + dr) * 8 + file + df])) add((rank + dr) * 8 + file + df);
      }
      if (type === 'k') addCastling(s, from, add);
    } else {
      const lines = type === 'r' ? ROOK_LINES : type === 'b' ? BISHOP_LINES : QUEEN_LINES;
      for (const [df, dr] of lines) {
        for (let x = file + df, y = rank + dr; onBoard(x, y); x += df, y += dr) {
          const to = y * 8 + x;
          if (own(b[to])) break;
          add(to);
          if (b[to]) break;
        }
      }
    }
  }
  return moves;
}

/** Roszady: król i wieża na miejscach, pola między nimi wolne, król nie przechodzi przez szach. */
function addCastling(s: Position, from: number, add: (to: number, extra: Partial<Move>) => void) {
  const white = s.turn === 'w', base = white ? 0 : 56, enemy = !white;
  if (from !== base + 4 || isSquareAttacked(s.b, from, enemy)) return;
  const { b, cr } = s, rook = forSide('r', white);
  const free = (...squares: number[]) => squares.every(sq => !b[sq]);
  const safe = (...squares: number[]) => squares.every(sq => !isSquareAttacked(b, sq, enemy));
  if ((white ? cr.K : cr.k) && free(base + 5, base + 6) && b[base + 7] === rook && safe(base + 5, base + 6)) add(base + 6, { castle: 'K' });
  if ((white ? cr.Q : cr.q) && free(base + 1, base + 2, base + 3) && b[base] === rook && safe(base + 3, base + 2)) add(base + 2, { castle: 'Q' });
}

/** Nowa pozycja po ruchu (pierwotna zostaje bez zmian). */
export function applyMove(s: Position, m: Move): Position {
  const b = s.b.slice();
  const white = s.turn === 'w';
  b[m.to] = m.promo ? forSide(m.promo, white) : m.p;
  b[m.from] = null;
  if (m.epc) b[m.capSq] = null;
  if (m.castle) {
    const base = white ? 0 : 56;
    if (m.castle === 'K') { b[base + 5] = b[base + 7]; b[base + 7] = null; } else { b[base + 3] = b[base]; b[base] = null; }
  }
  const cr = { ...s.cr };
  if (m.p === 'K') cr.K = cr.Q = 0;
  if (m.p === 'k') cr.k = cr.q = 0;
  // Ruch z narożnika albo bicie na narożniku odbiera roszadę z tą wieżą.
  for (const sq of [m.from, m.to]) {
    if (sq === 0) cr.Q = 0;
    if (sq === 7) cr.K = 0;
    if (sq === 56) cr.q = 0;
    if (sq === 63) cr.k = 0;
  }
  return {
    b, turn: white ? 'b' : 'w', cr,
    ep: m.dbl ? (m.from + m.to) / 2 : -1,
    half: m.p.toLowerCase() === 'p' || m.cap ? 0 : s.half + 1,
  };
}

export const findKingSquare = (b: Board, white: boolean) => b.indexOf(white ? 'K' : 'k');

const leavesKingSafe = (s: Position, m: Move) => {
  const next = applyMove(s, m), white = s.turn === 'w';
  return !isSquareAttacked(next.b, findKingSquare(next.b, white), !white);
};

export const generateLegalMoves = (s: Position) => generatePseudoLegalMoves(s).filter(m => leavesKingSafe(s, m));

export function isKingInCheck(s: Position) {
  const white = s.turn === 'w';
  return isSquareAttacked(s.b, findKingSquare(s.b, white), !white);
}

/**
 * Klucz pozycji do wykrywania trzykrotnego powtórzenia. Pole bicia w przelocie liczy się
 * tylko wtedy, gdy takie bicie jest naprawdę możliwe (jak w przepisach FIDE).
 */
export function positionKey(s: Position) {
  const ep = s.ep >= 0 && generateLegalMoves(s).some(m => m.epc) ? s.ep : -1;
  return s.b.map(p => p || '.').join('') + s.turn + (s.cr.K ? 'K' : '') + (s.cr.Q ? 'Q' : '') + (s.cr.k ? 'k' : '') + (s.cr.q ? 'q' : '') + ep;
}

/** Brak materiału do mata: K–K, K+lekka–K, K+G–K+G z gońcami na polach tego samego koloru. */
export function isInsufficientMaterial(b: Board) {
  const rest: [string, number][] = [];
  b.forEach((p, i) => { if (p && p.toLowerCase() !== 'k') rest.push([p.toLowerCase(), i]); });
  if (rest.length === 0) return true;
  if (rest.length === 1) return rest[0][0] === 'b' || rest[0][0] === 'n';
  if (rest.every(([type]) => type === 'b')) {
    const colors = rest.map(([, i]) => ((i & 7) + (i >> 3)) % 2);
    return colors.every(c => c === colors[0]);
  }
  return false;
}

// ===== Komputer =====

export type Level = 'easy' | 'normal' | 'hard';
export interface LevelSettings {
  /** głębokość analizy w półruchach */
  depth: number;
  /** losowy szum oceny w centypionach — im większy, tym częstsze pomyłki */
  noise: number;
  /** ile sekund (od–do) komputer co najmniej „myśli”, żeby gracz widział namysł */
  think: [number, number];
  /** trudny pogłębia analizę, dopóki starcza czasu (sekundy) */
  timeBudget?: number;
}

export const LEVELS: Record<Level, LevelSettings> = {
  easy: { depth: 2, noise: 160, think: [1.2, 2.2] },
  normal: { depth: 3, noise: 40, think: [1.8, 3] },
  hard: { depth: 4, noise: 8, think: [2.4, 4], timeBudget: 3 },
};

/** Ocena materiału i ustawienia z punktu widzenia białych. */
function evaluateForWhite(b: Board) {
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const type = p.toLowerCase(), white = isWhite(p), file = i & 7, rank = i >> 3;
    const center = (3.5 - Math.abs(file - 3.5)) + (3.5 - Math.abs(rank - 3.5));
    let value = VALUE[type];
    if (type === 'n' || type === 'b') value += center * 6;
    else if (type === 'q') value += center * 2;
    else if (type === 'p') value += (white ? rank - 1 : 6 - rank) * 8 + (file > 1 && file < 6 ? center * 3 : 0);
    else if (type === 'k') value += white ? (rank === 0 ? 15 : -rank * 12) : (rank === 7 ? 15 : -(7 - rank) * 12);
    score += white ? value : -value;
  }
  return score;
}

/** Najpierw bicia cenną figurą słabszą (MVV-LVA) i promocje — alfa-beta tnie wtedy więcej. */
const ordering = (m: Move) => (m.cap ? VALUE[m.cap.toLowerCase()] * 10 - VALUE[m.p.toLowerCase()] + 10 : 0) + (m.promo ? VALUE[m.promo] : 0);
const byPriority = (a: Move, b: Move) => ordering(b) - ordering(a);

/** Dogrywa same bicia, żeby ocena nie urywała się w połowie wymiany. */
function quiescence(s: Position, alpha: number, beta: number, depth: number): number {
  const standPat = evaluateForWhite(s.b) * (s.turn === 'w' ? 1 : -1);
  if (standPat >= beta) return standPat;
  if (standPat > alpha) alpha = standPat;
  if (depth > 3) return alpha;
  for (const m of generatePseudoLegalMoves(s).filter(move => move.cap).sort(byPriority)) {
    if (!leavesKingSafe(s, m)) continue;
    const score = -quiescence(applyMove(s, m), -beta, -alpha, depth + 1);
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

/** Negamax z cięciami alfa-beta. Mat szybszy = lepszy (ply). */
function negamax(s: Position, depth: number, alpha: number, beta: number, ply: number): number {
  if (depth === 0) return quiescence(s, alpha, beta, 0);
  const moves = generateLegalMoves(s);
  if (!moves.length) return isKingInCheck(s) ? -100000 + ply : 0;
  if (s.half >= 100) return 0;
  moves.sort(byPriority);
  let best = -1e9;
  for (const m of moves) {
    const score = -negamax(applyMove(s, m), depth - 1, -beta, -alpha, ply + 1);
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

function scoreRootMoves(s: Position, moves: Move[], depth: number): [Move, number][] {
  let alpha = -1e9;
  return moves.map(m => {
    const score = -negamax(applyMove(s, m), depth - 1, -1e9, -alpha, 1);
    if (score > alpha) alpha = score;
    return [m, score];
  });
}

/**
 * Ruch komputera. options: głębokość albo ustawienia poziomu (np. LEVELS.hard).
 * Z timeBudget analiza pogłębia się o półruch, dopóki poprzednia iteracja była dość szybka —
 * na wolnym telefonie kolejny poziom po prostu odpada.
 */
export function chooseComputerMove(s: Position, options: number | Partial<LevelSettings> = 4): Move | null {
  const { depth = 4, noise = 14, timeBudget = 0 } = typeof options === 'number' ? { depth: options } : options;
  let moves = generateLegalMoves(s).sort(byPriority);
  if (!moves.length) return null;
  const start = Date.now();
  let scored = scoreRootMoves(s, moves, depth);
  for (let d = depth + 1; timeBudget && d <= depth + 2; d++) {
    const used = (Date.now() - start) / 1000;
    if (used * 8 > timeBudget) break; // kolejny poziom trwa zwykle kilka razy dłużej
    moves = scored.sort((a, b) => b[1] - a[1]).map(([m]) => m);
    scored = scoreRootMoves(s, moves, d);
  }
  let best = scored[0][0], bestScore = -Infinity;
  for (const [m, score] of scored) {
    const noisy = score + (Math.random() - .5) * 2 * noise;
    if (noisy > bestScore) { bestScore = noisy; best = m; }
  }
  return best;
}
