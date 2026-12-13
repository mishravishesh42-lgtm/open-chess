import type { Chess } from 'chess.js';

export interface GameOutcome {
  over: boolean;
  winner: 'white' | 'black' | null;
  reason: 'checkmate' | 'stalemate' | 'threefold repetition' | 'insufficient material' | '50-move rule' | null;
}

export function getGameOutcome(game: Chess): GameOutcome {
  if (game.isCheckmate()) {
    return { over: true, winner: game.turn() === 'w' ? 'black' : 'white', reason: 'checkmate' };
  }
  if (game.isStalemate()) return { over: true, winner: null, reason: 'stalemate' };
  if (game.isThreefoldRepetition()) return { over: true, winner: null, reason: 'threefold repetition' };
  if (game.isInsufficientMaterial()) return { over: true, winner: null, reason: 'insufficient material' };
  if (game.isDraw()) return { over: true, winner: null, reason: '50-move rule' };
  return { over: false, winner: null, reason: null };
}
