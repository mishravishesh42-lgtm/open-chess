import type { Seat } from '../game/types';

export const RECONNECT_GRACE_MS = 60_000;
export const ROOM_INACTIVITY_TTL_MS = 2 * 60 * 60 * 1000;

export function isStaleRevision(currentRevision: number, incomingRevision: number): boolean {
  return incomingRevision <= currentRevision;
}

export function actionWasApplied(actionIds: readonly string[], actionId: string): boolean {
  return actionIds.includes(actionId);
}

export function mayClaimSeat(lastSeenAt: number | null, now: number, graceMs = RECONNECT_GRACE_MS): boolean {
  return lastSeenAt === null || now - lastSeenAt >= graceMs;
}

export function roomHasExpired(lastActivityAt: number, now: number): boolean {
  return now - lastActivityAt >= ROOM_INACTIVITY_TTL_MS;
}

export function oppositeSeat(seat: Seat): Seat {
  return seat === 'white' ? 'black' : 'white';
}
