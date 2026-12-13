import type { MoveSubmission, RoomCredentials, RoomSnapshot, Seat, TimeControlId } from '../game/types';

export type RoomActionName = 'move' | 'clock_sync' | 'draw_offer' | 'draw_response' | 'resign' | 'rematch_offer' | 'rematch_response' | 'player_left' | 'heartbeat';
export type RoomEventName = 'room_state' | 'move_accepted' | 'move_rejected' | 'clock_sync' | 'draw_offer' | 'draw_response' | 'resign' | 'rematch_offer' | 'rematch_response' | 'player_left';

interface ActionBase {
  type: RoomActionName;
  room_code: string;
  player_token: string;
  action_id: string;
  expected_revision: number;
  expected_ply: number;
}

export type RoomAction =
  | (ActionBase & { type: 'move'; move: MoveSubmission })
  | (ActionBase & { type: 'clock_sync' | 'draw_offer' | 'resign' | 'rematch_offer' | 'player_left' | 'heartbeat' })
  | (ActionBase & { type: 'draw_response' | 'rematch_response'; accept: boolean });

export interface CreateRoomRequest {
  type: 'create_room';
  action_id: string;
  player_token: string;
  time_control: TimeControlId;
  color_choice: 'white' | 'black' | 'random';
}

export interface JoinRoomRequest {
  type: 'join_room';
  room_code: string;
  player_token: string | null;
}

export type RoomRequest = CreateRoomRequest | JoinRoomRequest | RoomAction;

export type RoomEvent =
  | { type: 'room_state'; snapshot: RoomSnapshot }
  | { type: 'move_accepted'; snapshot: RoomSnapshot; move: RoomSnapshot['moves'][number]; action_id: string }
  | { type: 'move_rejected'; snapshot: RoomSnapshot; reason: string; message: string; action_id: string }
  | { type: 'clock_sync'; snapshot: RoomSnapshot }
  | { type: 'draw_offer'; snapshot: RoomSnapshot; offered_by: Seat }
  | { type: 'draw_response'; snapshot: RoomSnapshot; accepted: boolean }
  | { type: 'resign'; snapshot: RoomSnapshot; winner: Seat }
  | { type: 'rematch_offer'; snapshot: RoomSnapshot; offered_by: Seat }
  | { type: 'rematch_response'; snapshot: RoomSnapshot; accepted: boolean; colors_swapped: boolean }
  | { type: 'player_left'; snapshot: RoomSnapshot; left_seat: Seat };

export interface FunctionReply {
  ok: boolean;
  type?: string;
  snapshot?: RoomSnapshot;
  credentials?: RoomCredentials;
  server_now?: number;
  move?: RoomSnapshot['moves'][number];
  action_id?: string;
  reason?: string;
  message?: string;
  error?: string;
}

export function isRoomEvent(value: unknown): value is RoomEvent {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.type === 'string'
    && typeof record.snapshot === 'object'
    && record.snapshot !== null
    && typeof (record.snapshot as Record<string, unknown>).revision === 'number';
}
