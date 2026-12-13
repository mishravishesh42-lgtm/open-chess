import { memo } from 'react';
import type { PieceSymbol, Square as ChessSquare } from 'chess.js';

interface SquareProps {
  square: ChessSquare;
  displayRank: number;
  displayFile: number;
  piece: { color: 'w' | 'b'; type: PieceSymbol } | undefined;
  selected: boolean;
  legal: boolean;
  capture: boolean;
  lastMove: boolean;
  checked: boolean;
  focused: boolean;
}

function SquareView({
  square,
  displayRank,
  displayFile,
  piece,
  selected,
  legal,
  capture,
  lastMove,
  checked,
  focused,
}: SquareProps) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  const isLight = (file + rank) % 2 === 0;
  const colorName = piece ? (piece.color === 'w' ? 'white' : 'black') : '';
  const name = piece ? `${colorName} ${piece.type === 'n' ? 'knight' : piece.type === 'p' ? 'pawn' : ({ k: 'king', q: 'queen', r: 'rook', b: 'bishop' } as const)[piece.type]}` : 'empty';
  const ariaLabel = `${square}, ${name}${selected ? ', selected' : ''}${checked ? ', in check' : ''}`;

  return (
    <button
      className={[
        'board-square',
        isLight ? 'board-square--light' : 'board-square--dark',
        selected ? 'is-selected' : '',
        lastMove ? 'is-last-move' : '',
        checked ? 'is-check' : '',
      ].filter(Boolean).join(' ')}
      type="button"
      role="gridcell"
      aria-label={ariaLabel}
      aria-selected={selected}
      aria-current={checked ? 'true' : undefined}
      tabIndex={focused ? 0 : -1}
      data-square={square}
      onFocus={() => undefined}
    >
      {displayFile === 0 && <span className="board-coordinate board-coordinate--rank" aria-hidden="true">{rank}</span>}
      {displayRank === 7 && <span className="board-coordinate board-coordinate--file" aria-hidden="true">{String.fromCharCode(97 + file)}</span>}
      {legal && !capture && <span className="move-dot" aria-hidden="true" />}
      {legal && capture && <span className="capture-ring" aria-hidden="true" />}
    </button>
  );
}

function areSquarePropsEqual(previous: SquareProps, next: SquareProps): boolean {
  return previous.square === next.square
    && previous.displayRank === next.displayRank
    && previous.displayFile === next.displayFile
    && previous.piece?.color === next.piece?.color
    && previous.piece?.type === next.piece?.type
    && previous.selected === next.selected
    && previous.legal === next.legal
    && previous.capture === next.capture
    && previous.lastMove === next.lastMove
    && previous.checked === next.checked
    && previous.focused === next.focused;
}

export const BoardSquare = memo(SquareView, areSquarePropsEqual);
