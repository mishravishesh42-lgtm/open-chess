import type { RealtimeChannel } from '@supabase/supabase-js';
import type { JoinedRoom, RoomSnapshot, TimeControlId } from '../game/types';
import type { CreateRoomRequest, FunctionReply, JoinRoomRequest, RoomAction, RoomEvent, RoomEventName } from './contracts';
import { isRoomEvent } from './contracts';
import { getSupabaseClient } from './supabase';

const TOKEN_PREFIX = 'open-chess:player:';
const PENDING_CREATE_KEY = 'open-chess:pending-create';
const EVENT_NAMES: RoomEventName[] = ['room_state', 'move_accepted', 'move_rejected', 'clock_sync', 'draw_offer', 'draw_response', 'resign', 'rematch_offer', 'rematch_response', 'player_left'];

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

function storageKey(code: string): string {
  return `${TOKEN_PREFIX}${code}`;
}

export function loadPlayerToken(code: string): string | null {
  return localStorage.getItem(storageKey(code));
}

function savePlayerToken(code: string, token: string): void {
  localStorage.setItem(storageKey(code), token);
}

export function clearPlayerToken(code: string): void {
  localStorage.removeItem(storageKey(code));
}

function saveSession(joined: JoinedRoom): JoinedRoom {
  savePlayerToken(joined.room.code, joined.credentials.playerToken);
  return joined;
}

async function invoke(request: CreateRoomRequest | JoinRoomRequest | RoomAction): Promise<FunctionReply> {
  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke<FunctionReply>('chess-room', { body: request });
  if (error) throw new Error(error.message || 'Room service is unavailable.');
  if (!data || typeof data.ok !== 'boolean') throw new Error('The room service returned an invalid response.');
  return data;
}

function requireJoinedRoom(reply: FunctionReply): JoinedRoom {
  if (!reply.ok || !reply.snapshot || !reply.credentials || typeof reply.server_now !== 'number') {
    throw new Error(reply.message ?? reply.error ?? 'The room could not be opened.');
  }
  return { room: reply.snapshot, credentials: reply.credentials, serverNow: reply.server_now };
}

export async function createRoom(timeControl: TimeControlId, colorChoice: 'white' | 'black' | 'random'): Promise<JoinedRoom> {
  const cached = localStorage.getItem(PENDING_CREATE_KEY);
  let actionId: string = crypto.randomUUID();
  let playerToken = randomToken();
  if (cached) {
    try {
      const pending = JSON.parse(cached) as { actionId?: string; playerToken?: string; timeControl?: TimeControlId; colorChoice?: string; at?: number };
      if (pending.actionId && pending.playerToken && pending.timeControl === timeControl && pending.colorChoice === colorChoice && Date.now() - (pending.at ?? 0) < 10 * 60_000) {
        actionId = pending.actionId;
        playerToken = pending.playerToken;
      }
    } catch {
      localStorage.removeItem(PENDING_CREATE_KEY);
    }
  }
  localStorage.setItem(PENDING_CREATE_KEY, JSON.stringify({ actionId, playerToken, timeControl, colorChoice, at: Date.now() }));
  const request: CreateRoomRequest = { type: 'create_room', action_id: actionId, player_token: playerToken, time_control: timeControl, color_choice: colorChoice };
  const joined = saveSession(requireJoinedRoom(await invoke(request)));
  localStorage.removeItem(PENDING_CREATE_KEY);
  return joined;
}

export async function joinRoom(code: string): Promise<JoinedRoom> {
  const normalized = code.trim().toUpperCase();
  const existingToken = loadPlayerToken(normalized);
  const playerToken = existingToken ?? randomToken();
  if (!existingToken) savePlayerToken(normalized, playerToken);
  const request: JoinRoomRequest = { type: 'join_room', room_code: normalized, player_token: playerToken };
  return saveSession(requireJoinedRoom(await invoke(request)));
}

export async function sendRoomAction(action: RoomAction): Promise<FunctionReply> {
  return invoke(action);
}

export function refreshRealtimeToken(accessToken: string): void {
  getSupabaseClient().realtime.setAuth(accessToken);
}

export function subscribeToRoom(
  code: string,
  accessToken: string,
  onEvent: (event: RoomEvent) => void,
  onStatus: (status: 'connected' | 'disconnected' | 'error') => void,
): { channel: RealtimeChannel; unsubscribe: () => Promise<void> } {
  const client = getSupabaseClient();
  client.realtime.setAuth(accessToken);
  const channel = client.channel(`open-chess:${code}`, { config: { private: true } });
  for (const eventName of EVENT_NAMES) {
    channel.on('broadcast', { event: eventName }, (message) => {
      const payload: unknown = message.payload;
      if (isRoomEvent(payload)) onEvent(payload);
    });
  }
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') onStatus('connected');
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') onStatus('error');
    else if (status === 'CLOSED') onStatus('disconnected');
  });
  return { channel, unsubscribe: async () => { await client.removeChannel(channel); } };
}

export function roomStateFromReply(reply: FunctionReply): RoomSnapshot | null {
  return reply.ok && reply.snapshot ? reply.snapshot : null;
}
