import type { PointerEvent } from 'react';
import type { PieceSymbol } from 'chess.js';

export type PieceColor = 'w' | 'b';

const names: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

interface PieceProps {
  color: PieceColor;
  type: PieceSymbol;
  square: string;
  id: string;
  dragging?: boolean;
  styleTransform: string;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
}

export function Piece({ color, type, square, id, dragging = false, styleTransform, onPointerDown }: PieceProps) {
  return (
    <div
      className={`board-piece board-piece--${color === 'w' ? 'white' : 'black'}${dragging ? ' is-dragging' : ''}`}
      data-piece-id={id}
      data-piece-square={square}
      data-square={square}
      aria-hidden="true"
      style={{ transform: styleTransform }}
      onPointerDown={onPointerDown}
    >
      <svg viewBox="0 0 100 100" focusable="false">
        <use href={`#piece-${type}`} />
      </svg>
      <span className="sr-only">{color === 'w' ? 'White' : 'Black'} {names[type]}</span>
    </div>
  );
}
