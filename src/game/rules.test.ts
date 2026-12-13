import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { getGameOutcome } from './rules';

describe('FIDE rule adapter backed by chess.js', () => {
  it('supports underpromotion', () => {
    const game = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    const move = game.move({ from: 'a7', to: 'a8', promotion: 'n' });
    expect(move.promotion).toBe('n');
    expect(game.get('a8')).toEqual({ color: 'w', type: 'n' });
  });

  it('allows en passant and removes the captured pawn', () => {
    const game = new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    expect(game.moves({ square: 'e5', verbose: true }).some((move) => move.to === 'd6' && move.flags.includes('e'))).toBe(true);
    const move = game.move({ from: 'e5', to: 'd6' });
    expect(move.flags.includes('e')).toBe(true);
    expect(game.get('d5')).toBeUndefined();
    expect(game.get('d6')).toEqual({ color: 'w', type: 'p' });
  });

  it('keeps both castling rights until used and executes either side', () => {
    const game = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(game.moves({ square: 'e1' })).toContain('O-O');
    expect(game.moves({ square: 'e1' })).toContain('O-O-O');
    game.move('O-O');
    expect(game.get('g1')).toEqual({ color: 'w', type: 'k' });
    expect(game.get('f1')).toEqual({ color: 'w', type: 'r' });
    expect(game.moves({ square: 'e8' })).toContain('O-O-O');
    game.move('O-O-O');
    expect(game.get('c8')).toEqual({ color: 'b', type: 'k' });
    expect(game.get('d8')).toEqual({ color: 'b', type: 'r' });
  });

  it('detects threefold repetition after a repeated reversible position', () => {
    const game = new Chess();
    for (const san of ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8']) game.move(san);
    expect(getGameOutcome(game)).toEqual({ over: true, winner: null, reason: 'threefold repetition' });
  });

  it('ends by insufficient material and the 50-move rule', () => {
    const kingsOnly = new Chess('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    expect(getGameOutcome(kingsOnly).reason).toBe('insufficient material');
    const fiftyMove = new Chess('4k3/8/8/8/8/8/4R3/4K3 w - - 99 1');
    fiftyMove.move('Re3');
    expect(getGameOutcome(fiftyMove).reason).toBe('50-move rule');
  });
});
