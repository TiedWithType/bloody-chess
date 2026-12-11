import {
  createInitialPosition, generateLegalMoves, applyMove, findKingSquare,
  isKingInCheck, chooseComputerMove, positionKey, isInsufficientMaterial,
} from '../chess-engine.js';

/**
 * Obiektowa warstwa API silnika szachowego. Nie przechowuje stanu partii,
 * więc można jej używać do testów i wielu niezależnych pozycji.
 */
export class ChessEngine {
  createInitialPosition() { return createInitialPosition(); }
  calculateLegalMoves(position) { return generateLegalMoves(position); }
  applyMove(position, move) { return applyMove(position, move); }
  findKingSquare(board, whiteToMove) { return findKingSquare(board, whiteToMove); }
  isKingInCheck(position) { return isKingInCheck(position); }
  chooseComputerMove(position, depth = 4) { return chooseComputerMove(position, depth); }
  positionKey(position) { return positionKey(position); }
  isInsufficientMaterial(board) { return isInsufficientMaterial(board); }
}
