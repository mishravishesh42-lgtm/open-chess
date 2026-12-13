import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { Chess, type PieceSymbol, type Square } from 'npm:chess.js@1.4.0';

type Seat = 'white' | 'black';
type RoomStatus = 'waiting' | 'active' | 'finished';
type TimeControl = '1+0' | '3+2' | '5+0' | '10+0' | '15+10' | 'unlimited';
type EventName = 'room_state' | 'move_accepted' | 'clock_sync' | 'draw_offer' | 'draw_response' | 'resign' | 'rematch_offer' | 'rematch_response' | 'player_left';

type StoredMove = { from: Square; to: Square; promotion?: PieceSymbol; san: string; fen: string; ply: number; at: number };
interface RoomRow {
  code: string;
  status: RoomStatus;
  time_control: TimeControl;
  fen: string;
  moves: StoredMove[];
  revision: number;
  ply: number;
  active_seat: Seat | null;
  white_ms: number | null;
  black_ms: number | null;
  increment_ms: number;
  turn_started_at: number | null;
  white_token_hash: string | null;
  black_token_hash: string | null;
  white_last_seen_at: number | null;
  black_last_seen_at: number | null;
  draw_offer_by: Seat | null;
  rematch_offered_by: Seat | null;
  result: string | null;
  result_reason: string | null;
  last_activity_at: number;
  create_action_id: string;
  action_ids: string[];
  recent_action_times: number[];
}

interface RoomSnapshot {
  code: string;
  status: RoomStatus;
  fen: string;
  moves: StoredMove[];
  revision: number;
  ply: number;
  whiteMs: number | null;
  blackMs: number | null;
  turnStartedAt: number | null;
  incrementMs: number;
  activeSeat: Seat | null;
  result: string | null;
  resultReason: string | null;
  drawOfferedBy: Seat | null;
  rematchOfferedBy: Seat | null;
  whiteConnected: boolean;
  blackConnected: boolean;
  whiteLastSeenAt: number | null;
  blackLastSeenAt: number | null;
  timeControl: TimeControl;
}

interface Credentials { playerToken: string; accessToken: string; seat: Seat }
interface FunctionReply {
  ok: boolean;
  type?: string;
  snapshot?: RoomSnapshot;
  credentials?: Credentials;
  server_now?: number;
  move?: StoredMove;
  action_id?: string;
  reason?: string;
  message?: string;
  error?: string;
}

type JsonRecord = Record<string, unknown>;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const TOKEN_LENGTH = 32;
const RECONNECT_MS = 60_000;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const ACTION_WINDOW_MS = 10_000;
const MAX_ACTIONS_PER_WINDOW = 40;
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const controls: Record<TimeControl, { initial: number | null; increment: number }> = {
  '1+0': { initial: 60_000, increment: 0 },
  '3+2': { initial: 180_000, increment: 2_000 },
  '5+0': { initial: 300_000, increment: 0 },
  '10+0': { initial: 600_000, increment: 0 },
  '15+10': { initial: 900_000, increment: 10_000 },
  unlimited: { initial: null, increment: 0 },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyText(value: unknown, maxLength = 128): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
}

function seatOther(seat: Seat): Seat { return seat === 'white' ? 'black' : 'white'; }
function colorForSeat(seat: Seat): 'w' | 'b' { return seat === 'white' ? 'w' : 'b'; }
function seatForColor(color: 'w' | 'b'): Seat { return color === 'w' ? 'white' : 'black'; }
function isSeat(value: unknown): value is Seat { return value === 'white' || value === 'black'; }
function isTimeControl(value: unknown): value is TimeControl { return typeof value === 'string' && Object.hasOwn(controls, value); }

function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function randomCode(): string {
  let code = '';
  const limit = Math.floor(256 / CODE_ALPHABET.length) * CODE_ALPHABET.length;
  while (code.length < CODE_LENGTH) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    for (const byte of bytes) {
      if (byte >= limit) continue;
      code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
      if (code.length === CODE_LENGTH) break;
    }
  }
  return code;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function encodeBase64Url(value: string): string {
  return btoa(value).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

async function issueAccessToken(roomCode: string, seat: Seat): Promise<string> {
  const secret = Deno.env.get('SUPABASE_JWT_SECRET');
  if (!secret) throw new Error('Missing SUPABASE_JWT_SECRET.');
  const now = Math.floor(Date.now() / 1000);
  const head = encodeBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const claims = encodeBase64Url(JSON.stringify({
    aud: 'authenticated',
    role: 'authenticated',
    iss: 'supabase',
    sub: crypto.randomUUID(),
    room_code: roomCode,
    seat,
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${head}.${claims}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(unsigned));
  const bytes = Array.from(new Uint8Array(signature), (byte) => String.fromCharCode(byte)).join('');
  return `${unsigned}.${encodeBase64Url(bytes)}`;
}

function supabaseAdmin() {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Supabase Edge Function service configuration is missing.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

function makeSnapshot(room: RoomRow, now: number): RoomSnapshot {
  return {
    code: room.code,
    status: room.status,
    fen: room.fen,
    moves: room.moves,
    revision: Number(room.revision),
    ply: Number(room.ply),
    whiteMs: room.white_ms === null ? null : Number(room.white_ms),
    blackMs: room.black_ms === null ? null : Number(room.black_ms),
    turnStartedAt: room.turn_started_at === null ? null : Number(room.turn_started_at),
    incrementMs: room.increment_ms,
    activeSeat: room.active_seat,
    result: room.result,
    resultReason: room.result_reason,
    drawOfferedBy: room.draw_offer_by,
    rematchOfferedBy: room.rematch_offered_by,
    whiteConnected: room.white_last_seen_at !== null && now - Number(room.white_last_seen_at) < RECONNECT_MS,
    blackConnected: room.black_last_seen_at !== null && now - Number(room.black_last_seen_at) < RECONNECT_MS,
    whiteLastSeenAt: room.white_last_seen_at === null ? null : Number(room.white_last_seen_at),
    blackLastSeenAt: room.black_last_seen_at === null ? null : Number(room.black_last_seen_at),
    timeControl: room.time_control,
  };
}

async function loadRoom(admin: ReturnType<typeof supabaseAdmin>, code: string, now: number): Promise<RoomRow | null> {
  const { data, error } = await admin.from('chess_rooms').select('*').eq('code', code).maybeSingle();
  if (error) throw new Error('Room state could not be read.');
  if (!data) return null;
  const room = data as RoomRow;
  if (now - Number(room.last_activity_at) >= ROOM_TTL_MS) {
    await admin.from('chess_rooms').delete().eq('code', room.code);
    return null;
  }
  return room;
}

function seatForToken(room: RoomRow, tokenHash: string): Seat | null {
  if (room.white_token_hash === tokenHash) return 'white';
  if (room.black_token_hash === tokenHash) return 'black';
  return null;
}

async function credentials(roomCode: string, playerToken: string, seat: Seat): Promise<Credentials> {
  return { playerToken, seat, accessToken: await issueAccessToken(roomCode, seat) };
}

async function broadcast(roomCode: string, eventName: EventName, payload: JsonRecord): Promise<void> {
  const admin = supabaseAdmin();
  const channel = admin.channel(`open-chess:${roomCode}`, { config: { private: true } });
  await channel.send({ type: 'broadcast', event: eventName, payload });
  await admin.removeChannel(channel);
}

async function writeRoom(
  admin: ReturnType<typeof supabaseAdmin>,
  room: RoomRow,
  actionId: string,
  now: number,
  changes: Partial<RoomRow>,
  increasePly = false,
): Promise<RoomRow | null> {
  const recentTimes = room.recent_action_times.filter((time) => now - Number(time) < ACTION_WINDOW_MS);
  if (recentTimes.length >= MAX_ACTIONS_PER_WINDOW) throw new Error('Too many actions. Please wait a moment.');
  const actionIds = [...room.action_ids, actionId].slice(-128);
  const { data, error } = await admin.from('chess_rooms').update({
    ...changes,
    revision: Number(room.revision) + 1,
    ply: Number(room.ply) + (increasePly ? 1 : 0),
    last_activity_at: now,
    action_ids: actionIds,
    recent_action_times: [...recentTimes, now],
  }).eq('code', room.code).eq('revision', room.revision).select('*').maybeSingle();
  if (error) throw new Error('Room update could not be committed.');
  return data ? data as RoomRow : null;
}

function restoreGame(room: RoomRow): Chess {
  const game = new Chess();
  for (const move of room.moves) {
    game.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
  }
  return game;
}

function drawReason(game: Chess): string {
  if (game.isStalemate()) return 'stalemate';
  if (game.isThreefoldRepetition()) return 'threefold repetition';
  if (game.isInsufficientMaterial()) return 'insufficient material';
  return '50-move rule';
}

function flaggedResult(game: Chess, losingSeat: Seat): { result: string; reason: string } {
  if (game.isInsufficientMaterial()) return { result: 'draw', reason: 'flag fall — insufficient mating material' };
  return { result: seatOther(losingSeat), reason: 'flag fall' };
}

function clockValue(room: RoomRow, seat: Seat): number | null {
  return seat === 'white' ? room.white_ms : room.black_ms;
}

function clockPatch(room: RoomRow, seat: Seat, value: number | null): Partial<RoomRow> {
  return seat === 'white' ? { white_ms: value } : { black_ms: value };
}

async function createRoom(body: JsonRecord, now: number): Promise<Response> {
  const actionId = body.action_id;
  const playerToken = body.player_token;
  const timeControl = body.time_control;
  const colorChoice = body.color_choice;
  if (!nonEmptyText(actionId, 100) || !nonEmptyText(playerToken, 128) || !isTimeControl(timeControl)
    || !['white', 'black', 'random'].includes(String(colorChoice))) {
    return json({ ok: false, error: 'Invalid room settings.' }, 400);
  }
  const admin = supabaseAdmin();
  const tokenHash = await sha256(playerToken);
  const existing = await admin.from('chess_rooms').select('*').eq('create_action_id', actionId).maybeSingle();
  if (existing.error) throw new Error('Room creation could not be checked.');
  if (existing.data) {
    const room = existing.data as RoomRow;
    const seat = seatForToken(room, tokenHash);
    if (!seat) return json({ ok: false, error: 'That room request has already been used.' }, 409);
    return json({ ok: true, type: 'room_state', snapshot: makeSnapshot(room, now), credentials: await credentials(room.code, playerToken, seat), server_now: now });
  }
  let hostSeat: Seat = colorChoice === 'random'
    ? (crypto.getRandomValues(new Uint8Array(1))[0]! % 2 === 0 ? 'white' : 'black')
    : colorChoice as Seat;
  const control = controls[timeControl];
  let created: RoomRow | null = null;
  for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
    const code = randomCode();
    const row = {
      code,
      status: 'waiting' as const,
      time_control: timeControl,
      fen: new Chess().fen(),
      moves: [] as StoredMove[],
      revision: 1,
      ply: 0,
      active_seat: null,
      white_ms: control.initial,
      black_ms: control.initial,
      increment_ms: control.increment,
      turn_started_at: null,
      white_token_hash: hostSeat === 'white' ? tokenHash : null,
      black_token_hash: hostSeat === 'black' ? tokenHash : null,
      white_last_seen_at: hostSeat === 'white' ? now : null,
      black_last_seen_at: hostSeat === 'black' ? now : null,
      draw_offer_by: null,
      rematch_offered_by: null,
      result: null,
      result_reason: null,
      last_activity_at: now,
      create_action_id: actionId,
      action_ids: [],
      recent_action_times: [now],
    };
    const result = await admin.from('chess_rooms').insert(row).select('*').maybeSingle();
    if (result.error) {
      const retryExisting = await admin.from('chess_rooms').select('*').eq('create_action_id', actionId).maybeSingle();
      if (retryExisting.data) {
        created = retryExisting.data as RoomRow;
        break;
      }
      if (!String(result.error.code).startsWith('23')) throw new Error('Room could not be created.');
      continue;
    }
    created = result.data as RoomRow | null;
  }
  if (!created) return json({ ok: false, error: 'A room could not be reserved. Please try again.' }, 503);
  const actualSeat = seatForToken(created, tokenHash) ?? hostSeat;
  return json({ ok: true, type: 'room_state', snapshot: makeSnapshot(created, now), credentials: await credentials(created.code, playerToken, actualSeat), server_now: now });
}

async function joinRoom(body: JsonRecord, now: number): Promise<Response> {
  const code = body.room_code;
  const suppliedToken = body.player_token;
  if (!nonEmptyText(code, 6) || !/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/u.test(code)) return json({ ok: false, error: 'Enter a valid six-character room code.' }, 400);
  if (suppliedToken !== null && !nonEmptyText(suppliedToken, 128)) return json({ ok: false, error: 'Invalid room token.' }, 400);
  const playerToken = typeof suppliedToken === 'string' ? suppliedToken : randomHex(TOKEN_LENGTH);
  const tokenHash = await sha256(playerToken);
  const admin = supabaseAdmin();
  const room = await loadRoom(admin, code, now);
  if (!room) return json({ ok: false, error: 'Room not found or expired.' }, 404);

  let seat = seatForToken(room, tokenHash);
  let updated: RoomRow | null = null;
  if (!seat) {
    if (room.status === 'finished') return json({ ok: false, error: 'This room has finished.' }, 409);
    const openSeat: Seat | null = room.white_token_hash === null ? 'white'
      : room.black_token_hash === null ? 'black'
        : null;
    const expiredSeat: Seat | null = room.white_token_hash !== null && room.white_last_seen_at !== null && now - Number(room.white_last_seen_at) >= RECONNECT_MS ? 'white'
      : room.black_token_hash !== null && room.black_last_seen_at !== null && now - Number(room.black_last_seen_at) >= RECONNECT_MS ? 'black'
        : null;
    seat = openSeat ?? expiredSeat ?? null;
    if (!seat) return json({ ok: false, error: 'This room already has two players.' }, 409);
    const changes: Partial<RoomRow> = seat === 'white'
      ? { white_token_hash: tokenHash, white_last_seen_at: now }
      : { black_token_hash: tokenHash, black_last_seen_at: now };
    const otherTokenHash = seat === 'white' ? room.black_token_hash : room.white_token_hash;
    if (room.status === 'waiting' && otherTokenHash !== null) {
      changes.status = 'active';
      changes.active_seat = 'white';
      changes.turn_started_at = now;
    }
    updated = await writeRoom(admin, room, `join:${tokenHash}`, now, changes);
    if (!updated) {
      const latest = await loadRoom(admin, code, now);
      return json({ ok: false, type: 'move_rejected', reason: 'stale_revision', message: 'Room changed while joining.', ...(latest ? { snapshot: makeSnapshot(latest, now) } : {}) }, 409);
    }
    seat = seatForToken(updated, tokenHash);
    if (!seat) return json({ ok: false, error: 'The seat could not be reserved.' }, 409);
  } else {
    const seen = seat === 'white' ? { white_last_seen_at: now } : { black_last_seen_at: now };
    const refreshed = await admin.from('chess_rooms').update({ ...seen, last_activity_at: now }).eq('code', room.code).eq('revision', room.revision).select('*').maybeSingle();
    if (refreshed.error) throw new Error('The player seat could not be refreshed.');
    updated = refreshed.data ? refreshed.data as RoomRow : (await loadRoom(admin, code, now)) ?? room;
  }
  const current = updated ?? room;
  if (current.status === 'active' || current.status === 'waiting') {
    await broadcast(code, 'room_state', { type: 'room_state', snapshot: makeSnapshot(current, now) });
  }
  return json({ ok: true, type: 'room_state', snapshot: makeSnapshot(current, now), credentials: await credentials(code, playerToken, seat), server_now: now });
}

async function handleAction(body: JsonRecord, now: number): Promise<Response> {
  const code = body.room_code;
  const playerToken = body.player_token;
  const actionId = body.action_id;
  const expectedRevision = body.expected_revision;
  const expectedPly = body.expected_ply;
  const actionName = body.type;
  if (!nonEmptyText(code, 6) || !/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/u.test(code)
    || !nonEmptyText(playerToken, 128) || !nonEmptyText(actionId, 100)
    || typeof expectedRevision !== 'number' || typeof expectedPly !== 'number') {
    return json({ ok: false, error: 'Invalid room action.' }, 400);
  }
  const allowed = ['move', 'clock_sync', 'draw_offer', 'draw_response', 'resign', 'rematch_offer', 'rematch_response', 'player_left', 'heartbeat'];
  if (typeof actionName !== 'string' || !allowed.includes(actionName)) return json({ ok: false, error: 'Unknown room action.' }, 400);
  const admin = supabaseAdmin();
  const room = await loadRoom(admin, code, now);
  if (!room) return json({ ok: false, error: 'Room not found or expired.' }, 404);
  const tokenHash = await sha256(playerToken);
  const seat = seatForToken(room, tokenHash);
  if (!seat) return json({ ok: false, error: 'This token does not own a seat in the room.' }, 403);
  if (room.action_ids.includes(actionId)) return json({ ok: true, type: 'room_state', snapshot: makeSnapshot(room, now), server_now: now });

  const recentTimes = room.recent_action_times.filter((time) => now - Number(time) < ACTION_WINDOW_MS);
  if (recentTimes.length >= MAX_ACTIONS_PER_WINDOW) return json({ ok: false, error: 'Too many actions. Please wait a moment.' }, 429);
  if (typeof expectedRevision !== 'number' || expectedRevision < 0 || expectedPly < 0) return json({ ok: false, error: 'Invalid room revision.' }, 400);

  if (actionName !== 'clock_sync' && (Number(room.revision) !== expectedRevision || Number(room.ply) !== expectedPly)) {
    const snapshot = makeSnapshot(room, now);
    return json({ ok: false, type: 'move_rejected', reason: 'stale_revision', message: 'The room changed. Your board has been updated.', snapshot, action_id: actionId }, 409);
  }

  if (actionName === 'clock_sync') {
    if (room.status !== 'active' || !room.active_seat || room.turn_started_at === null) {
      return json({ ok: true, type: 'clock_sync', snapshot: makeSnapshot(room, now), server_now: now });
    }
    const remaining = clockValue(room, room.active_seat);
    if (remaining === null || now - Number(room.turn_started_at) < remaining) {
      return json({ ok: true, type: 'clock_sync', snapshot: makeSnapshot(room, now), server_now: now });
    }
    const game = restoreGame(room);
    const flagged = flaggedResult(game, room.active_seat);
    const updated = await writeRoom(admin, room, actionId, now, {
      status: 'finished', result: flagged.result, result_reason: flagged.reason,
      active_seat: null, turn_started_at: null, draw_offer_by: null, rematch_offered_by: null,
    });
    if (!updated) return json({ ok: false, type: 'move_rejected', reason: 'stale_revision', message: 'The room changed; state was refreshed.', snapshot: makeSnapshot((await loadRoom(admin, code, now)) ?? room, now), action_id: actionId }, 409);
    const snapshot = makeSnapshot(updated, now);
    await broadcast(code, 'clock_sync', { type: 'clock_sync', snapshot });
    return json({ ok: true, type: 'clock_sync', snapshot, server_now: now });
  }

  if (actionName === 'heartbeat') {
    const changes: Partial<RoomRow> = seat === 'white' ? { white_last_seen_at: now } : { black_last_seen_at: now };
    const heartbeat = await admin.from('chess_rooms').update({ ...changes, last_activity_at: now }).eq('code', room.code).eq('revision', room.revision).select('*').maybeSingle();
    if (heartbeat.error) throw new Error('The player connection could not be refreshed.');
    const current = heartbeat.data ? heartbeat.data as RoomRow : (await loadRoom(admin, code, now)) ?? room;
    await broadcast(code, 'room_state', { type: 'room_state', snapshot: makeSnapshot(current, now) });
    return json({ ok: true, type: 'room_state', snapshot: makeSnapshot(current, now), credentials: await credentials(code, playerToken, seat), server_now: now });
  }

  if (actionName === 'player_left') {
    const changes: Partial<RoomRow> = seat === 'white' ? { white_last_seen_at: now } : { black_last_seen_at: now };
    const updated = await writeRoom(admin, room, actionId, now, changes);
    if (!updated) return json({ ok: false, error: 'Room changed. Try leaving again.' }, 409);
    const snapshot = makeSnapshot(updated, now);
    await broadcast(code, 'player_left', { type: 'player_left', snapshot, left_seat: seat });
    return json({ ok: true, type: 'player_left', snapshot, server_now: now });
  }

  if (actionName === 'move') {
    if (room.status !== 'active' || room.active_seat !== seat) return json({ ok: false, type: 'move_rejected', reason: 'not_your_turn', message: 'It is not your turn.', snapshot: makeSnapshot(room, now), action_id: actionId }, 409);
    const game = restoreGame(room);
    const remaining = clockValue(room, seat);
    const elapsed = room.turn_started_at === null ? 0 : Math.max(0, now - Number(room.turn_started_at));
    if (remaining !== null && elapsed >= remaining) {
      const flagged = flaggedResult(game, seat);
      const updated = await writeRoom(admin, room, actionId, now, {
        status: 'finished', result: flagged.result, result_reason: flagged.reason,
        active_seat: null, turn_started_at: null, draw_offer_by: null,
      });
      if (!updated) return json({ ok: false, type: 'move_rejected', reason: 'flag_fall', message: 'The clock reached zero before the move was accepted.', snapshot: makeSnapshot((await loadRoom(admin, code, now)) ?? room, now), action_id: actionId }, 409);
      const snapshot = makeSnapshot(updated, now);
      await broadcast(code, 'clock_sync', { type: 'clock_sync', snapshot });
      return json({ ok: false, type: 'move_rejected', reason: 'flag_fall', message: 'The clock reached zero before the move was accepted.', snapshot, action_id: actionId }, 409);
    }
    if (!isRecord(body.move) || typeof body.move.from !== 'string' || !/^[a-h][1-8]$/u.test(body.move.from)
      || typeof body.move.to !== 'string' || !/^[a-h][1-8]$/u.test(body.move.to)
      || (body.move.promotion !== undefined && !['q', 'r', 'b', 'n'].includes(String(body.move.promotion)))) {
      return json({ ok: false, type: 'move_rejected', reason: 'invalid_move', message: 'That move could not be read.', snapshot: makeSnapshot(room, now), action_id: actionId }, 400);
    }
    let played;
    try {
      played = game.move({ from: body.move.from as Square, to: body.move.to as Square, ...(body.move.promotion ? { promotion: body.move.promotion as PieceSymbol } : {}) });
    } catch {
      return json({ ok: false, type: 'move_rejected', reason: 'illegal_move', message: 'That move is not legal. The board is unchanged.', snapshot: makeSnapshot(room, now), action_id: actionId }, 409);
    }
    const ownRemaining = remaining === null ? null : Math.max(0, remaining - elapsed + room.increment_ms);
    const move: StoredMove = { from: played.from, to: played.to, ...(played.promotion ? { promotion: played.promotion } : {}), san: played.san, fen: game.fen(), ply: Number(room.ply) + 1, at: now };
    const nextMoves = [...room.moves, move];
    const resultReason = game.isCheckmate() ? 'checkmate'
      : game.isStalemate() ? 'stalemate'
        : game.isThreefoldRepetition() ? 'threefold repetition'
          : game.isInsufficientMaterial() ? 'insufficient material'
            : game.isDraw() ? '50-move rule'
              : null;
    const isFinished = resultReason !== null;
    const winner = game.isCheckmate() ? seatForColor(game.turn() === 'w' ? 'b' : 'w') : null;
    const changes: Partial<RoomRow> = {
      status: isFinished ? 'finished' : 'active',
      fen: game.fen(),
      moves: nextMoves,
      active_seat: isFinished ? null : seatForColor(game.turn()),
      turn_started_at: isFinished ? null : now,
      draw_offer_by: null,
      rematch_offered_by: null,
      result: winner ?? (isFinished ? 'draw' : null),
      result_reason: resultReason,
      ...clockPatch(room, seat, ownRemaining),
    };
    const updated = await writeRoom(admin, room, actionId, now, changes, true);
    if (!updated) {
      const latest = await loadRoom(admin, code, now);
      const snapshot = latest ? makeSnapshot(latest, now) : makeSnapshot(room, now);
      return json({ ok: false, type: 'move_rejected', reason: 'stale_revision', message: 'The other move arrived first. The board is up to date.', snapshot, action_id: actionId }, 409);
    }
    const snapshot = makeSnapshot(updated, now);
    const eventName: EventName = isFinished ? 'room_state' : 'move_accepted';
    await broadcast(code, eventName, { type: eventName, snapshot, move, action_id: actionId });
    return json({ ok: true, type: 'move_accepted', snapshot, move, action_id: actionId, server_now: now });
  }

  if (room.status !== 'active' && !['rematch_offer', 'rematch_response'].includes(actionName)) return json({ ok: false, error: 'This game has ended.' }, 409);
  let changes: Partial<RoomRow> = {};
  let eventName: EventName = 'room_state';
  let eventExtra: JsonRecord = {};
  if (actionName === 'draw_offer') {
    if (room.draw_offer_by) return json({ ok: false, error: 'A draw offer is already open.' }, 409);
    changes = { draw_offer_by: seat };
    eventName = 'draw_offer';
    eventExtra = { offered_by: seat };
  } else if (actionName === 'draw_response') {
    if (!isSeat(room.draw_offer_by) || room.draw_offer_by === seat || typeof body.accept !== 'boolean') return json({ ok: false, error: 'There is no draw offer to answer.' }, 409);
    changes = body.accept
      ? { status: 'finished', result: 'draw', result_reason: 'draw agreed', active_seat: null, turn_started_at: null, draw_offer_by: null }
      : { draw_offer_by: null };
    eventName = 'draw_response';
    eventExtra = { accepted: body.accept };
  } else if (actionName === 'resign') {
    if (room.status !== 'active') return json({ ok: false, error: 'This game has ended.' }, 409);
    const winner = seatOther(seat);
    changes = { status: 'finished', result: winner, result_reason: 'resignation', active_seat: null, turn_started_at: null, draw_offer_by: null };
    eventName = 'resign';
    eventExtra = { winner };
  } else if (actionName === 'rematch_offer') {
    if (room.status !== 'finished' || room.rematch_offered_by) return json({ ok: false, error: 'A rematch is not available right now.' }, 409);
    changes = { rematch_offered_by: seat };
    eventName = 'rematch_offer';
    eventExtra = { offered_by: seat };
  } else if (actionName === 'rematch_response') {
    if (!isSeat(room.rematch_offered_by) || room.rematch_offered_by === seat || typeof body.accept !== 'boolean') return json({ ok: false, error: 'There is no rematch offer to answer.' }, 409);
    eventName = 'rematch_response';
    eventExtra = { accepted: body.accept, colors_swapped: body.accept };
    if (body.accept) {
      const control = controls[room.time_control];
      changes = {
        status: 'active', fen: new Chess().fen(), moves: [], active_seat: 'white',
        white_ms: control.initial, black_ms: control.initial, turn_started_at: now,
        draw_offer_by: null, rematch_offered_by: null, result: null, result_reason: null,
        white_token_hash: room.black_token_hash, black_token_hash: room.white_token_hash,
        white_last_seen_at: room.black_last_seen_at, black_last_seen_at: room.white_last_seen_at,
      };
    } else {
      changes = { rematch_offered_by: null };
    }
  }
  const updated = await writeRoom(admin, room, actionId, now, changes);
  if (!updated) return json({ ok: false, error: 'Room changed. Please try again.' }, 409);
  const snapshot = makeSnapshot(updated, now);
  await broadcast(code, eventName, { type: eventName, snapshot, ...eventExtra });
  const tokenSeat = seatForToken(updated, tokenHash) ?? seat;
  return json({ ok: true, type: eventName, snapshot, server_now: now, ...(actionName === 'rematch_response' && body.accept ? { credentials: await credentials(code, playerToken, tokenSeat) } : {}) });
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ ok: false, error: 'Use POST for room actions.' }, 405);
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > 16_384) return json({ ok: false, error: 'Request is too large.' }, 413);
  try {
    const bodyValue: unknown = await request.json();
    if (!isRecord(bodyValue) || typeof bodyValue.type !== 'string') return json({ ok: false, error: 'Invalid request.' }, 400);
    const now = Date.now();
    if (bodyValue.type === 'create_room') return await createRoom(bodyValue, now);
    if (bodyValue.type === 'join_room') return await joinRoom(bodyValue, now);
    return await handleAction(bodyValue, now);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The room service is temporarily unavailable.';
    return json({ ok: false, error: message }, 500);
  }
});
