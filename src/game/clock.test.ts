import { describe, expect, it } from 'vitest';
import { displayedRemainingMs, flagHasFallen, formatClock, measureServerOffset } from './clock';
import { isValidRoomCode, normalizeRoomCode } from './room-code';

describe('clock math', () => {
  it('interpolates from the server turn start without trusting the browser clock', () => {
    expect(displayedRemainingMs({ remainingMs: 10_000, turnStartedAt: 50_000 }, 55_000, -1_000)).toBe(6_000);
  });

  it('clamps a clock at zero and flags at the exact boundary', () => {
    expect(displayedRemainingMs({ remainingMs: 1_000, turnStartedAt: 10_000 }, 11_500)).toBe(0);
    expect(flagHasFallen({ remainingMs: 1_000, turnStartedAt: 10_000 }, 11_000)).toBe(true);
  });

  it('does not decrement an unlimited clock and estimates a midpoint offset', () => {
    expect(displayedRemainingMs({ remainingMs: null, turnStartedAt: 10 }, 100)).toBeNull();
    expect(measureServerOffset(5_000, 1_000, 1_200)).toBe(3_900);
  });

  it('formats minutes, seconds, and tenths for compact clock cards', () => {
    expect(formatClock(null)).toBe('∞');
    expect(formatClock(60_000)).toBe('1:00.0');
    expect(formatClock(599_900)).toBe('9:59.9');
    expect(formatClock(3_599_000)).toBe('59:59');
  });
});

describe('room code validation', () => {
  it('normalizes pasted lowercase codes but rejects ambiguous characters and bad lengths', () => {
    expect(normalizeRoomCode('  abcd23 ')).toBe('ABCD23');
    expect(isValidRoomCode('abcd23')).toBe(true);
    expect(isValidRoomCode('AB0D23')).toBe(false);
    expect(isValidRoomCode('AB1D23')).toBe(false);
    expect(isValidRoomCode('ABCDE')).toBe(false);
  });
});
