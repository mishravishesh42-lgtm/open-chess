import { describe, expect, it } from 'vitest';
import { actionWasApplied, isStaleRevision, mayClaimSeat, oppositeSeat, RECONNECT_GRACE_MS, roomHasExpired, ROOM_INACTIVITY_TTL_MS } from './room-state';

describe('room state transition guards', () => {
  it('drops duplicate and older snapshots by monotonically increasing revision', () => {
    expect(isStaleRevision(12, 12)).toBe(true);
    expect(isStaleRevision(12, 11)).toBe(true);
    expect(isStaleRevision(12, 13)).toBe(false);
  });

  it('recognizes retried action IDs as already applied', () => {
    expect(actionWasApplied(['a', 'b'], 'b')).toBe(true);
    expect(actionWasApplied(['a', 'b'], 'c')).toBe(false);
  });

  it('keeps a disconnected seat through the grace period and then permits reclamation', () => {
    const now = 100_000;
    expect(mayClaimSeat(now - RECONNECT_GRACE_MS + 1, now)).toBe(false);
    expect(mayClaimSeat(now - RECONNECT_GRACE_MS, now)).toBe(true);
    expect(mayClaimSeat(null, now)).toBe(true);
  });

  it('expires rooms at two hours and swaps seats symmetrically', () => {
    const now = 5_000_000;
    expect(roomHasExpired(now - ROOM_INACTIVITY_TTL_MS, now)).toBe(true);
    expect(roomHasExpired(now - ROOM_INACTIVITY_TTL_MS + 1, now)).toBe(false);
    expect(oppositeSeat('white')).toBe('black');
    expect(oppositeSeat('black')).toBe('white');
  });
});
