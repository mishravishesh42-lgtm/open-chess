import type { Color, Move, PieceSymbol, Square } from 'chess.js';

export type Seat = 'white' | 'black';
export type GameStatus = 'waiting' | 'active' | 'finished';
export type ColorChoice = Seat | 'random';
export type TimeControlId = '1+0' | '3+2' | '5+0' | '10+0' | '15+10' | 'unlimited';

export interface TimeControl {
  id: TimeControlId;
  label: string;
  initialMs: number | null;
  incrementMs: number;
}

export interface RoomMove {
  from: Square;
  to: Square;
  promotion?: PieceSymbol;
  san: string;
  fen: string;
  ply: number;
  at: number;
}

export interface RoomSnapshot {
  code: string;
  status: GameStatus;
  fen: string;
  moves: RoomMove[];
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
  timeControl: TimeControlId;
}

export interface RoomCredentials {
  playerToken: string;
  accessToken: string;
  seat: Seat;
}

export interface JoinedRoom {
  room: RoomSnapshot;
  credentials: RoomCredentials;
  serverNow: number;
}

export interface MoveSubmission {
  from: Square;
  to: Square;
  promotion?: PieceSymbol;
}

export interface AcceptedMove {
  move: Move;
  fen: string;
  snapshot: RoomSnapshot;
}

export function chessColorForSeat(seat: Seat): Color {
  return seat === 'white' ? 'w' : 'b';
}

export function seatForColor(color: Color): Seat {
  return color === 'w' ? 'white' : 'black';
}
