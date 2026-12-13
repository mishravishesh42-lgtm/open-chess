export interface ClockState {
  remainingMs: number | null;
  turnStartedAt: number | null;
}

export function displayedRemainingMs(
  clock: ClockState,
  clientNow: number,
  serverNowOffset = 0,
): number | null {
  if (clock.remainingMs === null) return null;
  if (clock.turnStartedAt === null) return Math.max(0, clock.remainingMs);
  const elapsed = Math.max(0, clientNow + serverNowOffset - clock.turnStartedAt);
  return Math.max(0, clock.remainingMs - elapsed);
}

export function flagHasFallen(clock: ClockState, serverNow: number): boolean {
  if (clock.remainingMs === null || clock.turnStartedAt === null) return false;
  return serverNow - clock.turnStartedAt >= clock.remainingMs;
}

export function measureServerOffset(serverTime: number, sentAt: number, receivedAt: number): number {
  const midpoint = sentAt + Math.max(0, receivedAt - sentAt) / 2;
  return serverTime - midpoint;
}

export function formatClock(remainingMs: number | null): string {
  if (remainingMs === null) return '∞';
  const safeMs = Math.max(0, remainingMs);
  if (safeMs >= 600_000) {
    const totalSeconds = Math.ceil(safeMs / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }
  const minutes = Math.floor(safeMs / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  const tenths = Math.floor((safeMs % 1000) / 100);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`;
}
