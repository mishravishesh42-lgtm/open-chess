import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { Chess, type Move, type PieceSymbol, type Square as ChessSquare } from 'chess.js';
import type { Seat } from '../game/types';
import { BoardSquare } from './Square';
import { Piece } from './Piece';
import './Board.css';

type RenderPiece = { id: string; color: 'w' | 'b'; type: PieceSymbol; square: ChessSquare };
type GridPiece = { color: 'w' | 'b'; type: PieceSymbol };
type DragState = { pointerId: number; from: ChessSquare; startX: number; startY: number; moved: boolean; pieceId: string | null };

interface BoardProps {
  initialFen?: string;
  orientation?: Seat;
  canMove?: boolean;
  onMove?: (move: Move, nextFen: string) => void;
}

const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const promotionChoices: PieceSymbol[] = ['q', 'r', 'b', 'n'];
const promotionNames: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

function initialPieces(game: Chess): RenderPiece[] {
  return game.board().flatMap((row, rowIndex) => row.flatMap((piece, fileIndex) => {
    if (!piece) return [];
    const square = `${files[fileIndex]}${8 - rowIndex}` as ChessSquare;
    return [{ id: `piece-${square}`, color: piece.color, type: piece.type, square }];
  }));
}

function squareAtPointer(event: PointerEvent<HTMLDivElement>, rect: DOMRect, orientation: Seat): ChessSquare | null {
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  if (x < 0 || x >= 1 || y < 0 || y >= 1) return null;
  const fileIndex = Math.floor(x * 8);
  const rankIndex = Math.floor(y * 8);
  const file = orientation === 'white' ? fileIndex : 7 - fileIndex;
  const rank = orientation === 'white' ? 8 - rankIndex : 1 + rankIndex;
  return `${files[file]}${rank}` as ChessSquare;
}

function displaySquares(orientation: Seat): ChessSquare[] {
  const fileOrder = orientation === 'white' ? files : [...files].reverse();
  const rankOrder = orientation === 'white' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
  return rankOrder.flatMap((rank) => fileOrder.map((file) => `${file}${rank}` as ChessSquare));
}

export function Board({ initialFen, orientation = 'white', canMove = true, onMove }: BoardProps) {
  const gameRef = useRef(new Chess(initialFen));
  const boardRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [fen, setFen] = useState(gameRef.current.fen());
  const [pieces, setPieces] = useState<RenderPiece[]>(() => initialPieces(gameRef.current));
  const [selected, setSelected] = useState<ChessSquare | null>(null);
  const [focused, setFocused] = useState<ChessSquare>('e2');
  const [lastMove, setLastMove] = useState<{ from: ChessSquare; to: ChessSquare } | null>(null);
  const [draggedPiece, setDraggedPiece] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: ChessSquare; to: ChessSquare; color: 'w' | 'b' } | null>(null);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const game = gameRef.current;
  const rawBoard = game.board();
  const squarePieces = useMemo(() => {
    const mapped = new Map<ChessSquare, GridPiece>();
    rawBoard.forEach((row, rowIndex) => row.forEach((piece, fileIndex) => {
      if (piece) mapped.set(`${files[fileIndex]}${8 - rowIndex}` as ChessSquare, piece);
    }));
    return mapped;
  }, [fen, revision]);
  const legalMoves = useMemo(() => selected ? game.moves({ square: selected, verbose: true }) : [], [fen, selected, revision, game]);
  const legalTargets = useMemo(() => new Map(legalMoves.map((move) => [move.to, move])), [legalMoves]);
  const checkedSquare = useMemo(() => {
    if (!game.isCheck()) return null;
    for (let rowIndex = 0; rowIndex < rawBoard.length; rowIndex += 1) {
      const row = rawBoard[rowIndex];
      if (!row) continue;
      for (let fileIndex = 0; fileIndex < row.length; fileIndex += 1) {
        const piece = row[fileIndex];
        if (piece?.type === 'k' && piece.color === game.turn()) return `${files[fileIndex]}${8 - rowIndex}` as ChessSquare;
      }
    }
    return null;
  }, [fen, revision, game, rawBoard]);
  const squares = useMemo(() => displaySquares(orientation), [orientation]);

  useEffect(() => {
    if (!initialFen || initialFen === fen) return;
    try {
      const nextGame = new Chess(initialFen);
      gameRef.current = nextGame;
      setFen(nextGame.fen());
      setPieces(initialPieces(nextGame));
      setSelected(null);
      setLastMove(null);
      setRevision((value) => value + 1);
    } catch {
      setNotice('The latest position could not be loaded.');
    }
  }, [fen, initialFen]);

  const updatePieceTokens = useCallback((move: Move) => {
    setPieces((previous) => {
      const mover = previous.find((piece) => piece.square === move.from);
      if (!mover) return initialPieces(gameRef.current);
      const removedSquare = move.flags.includes('e') ? `${move.to[0]}${move.from[1]}` : move.to;
      let next = previous.filter((piece) => piece.square !== move.from && piece.square !== removedSquare);
      if (move.flags.includes('k') || move.flags.includes('q')) {
        const rank = move.from[1];
        const rookFrom = (move.flags.includes('k') ? `h${rank}` : `a${rank}`) as ChessSquare;
        const rookTo = (move.flags.includes('k') ? `f${rank}` : `d${rank}`) as ChessSquare;
        next = next.map((piece) => piece.square === rookFrom ? { ...piece, square: rookTo } : piece);
      }
      return next.concat({ ...mover, type: move.promotion ?? mover.type, square: move.to });
    });
  }, []);

  const commitMove = useCallback((from: ChessSquare, to: ChessSquare, promotion?: PieceSymbol) => {
    try {
      const move = gameRef.current.move({ from, to, ...(promotion ? { promotion } : {}) });
      const nextFen = gameRef.current.fen();
      updatePieceTokens(move);
      setFen(nextFen);
      setLastMove({ from: move.from, to: move.to });
      setSelected(null);
      setPendingPromotion(null);
      setNotice('');
      setRevision((value) => value + 1);
      onMove?.(move, nextFen);
    } catch {
      setNotice('That move is not legal here.');
      window.setTimeout(() => setNotice(''), 2200);
    }
  }, [onMove, updatePieceTokens]);

  const chooseSquare = useCallback((square: ChessSquare) => {
    if (!canMove || pendingPromotion) return;
    setFocused(square);
    if (selected) {
      const move = legalTargets.get(square);
      if (move) {
        if (move.promotion) setPendingPromotion({ from: move.from, to: move.to, color: game.turn() });
        else commitMove(move.from, move.to);
        return;
      }
    }
    const piece = squarePieces.get(square);
    if (piece) {
      setSelected(square);
      setNotice('');
    } else {
      setSelected(null);
    }
  }, [canMove, commitMove, game, legalTargets, pendingPromotion, selected, squarePieces]);

  const pointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (!canMove || event.button !== 0 || !boardRef.current) return;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-square]') : null;
    const square = target?.dataset.square as ChessSquare | undefined;
    if (!target || !square) return;
    event.preventDefault();
    const pieceTarget = target.closest<HTMLElement>('[data-piece-id]');
    const pieceId = pieceTarget?.dataset.pieceId ?? null;
    dragRef.current = { pointerId: event.pointerId, from: square, startX: event.clientX, startY: event.clientY, moved: false, pieceId };
    if (pieceId) {
      setDraggedPiece(pieceId);
      setDragOffset({ x: 0, y: 0 });
      setSelected(square);
    }
    boardRef.current.setPointerCapture(event.pointerId);
  }, [canMove]);

  const pointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !drag.pieceId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 8) return;
    drag.moved = true;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => setDragOffset({ x: dx, y: dy }));
  }, []);

  const clearDrag = useCallback(() => {
    dragRef.current = null;
    setDraggedPiece(null);
    setDragOffset(null);
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const pointerUp = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !boardRef.current) return;
    const targetSquare = squareAtPointer(event, boardRef.current.getBoundingClientRect(), orientation);
    const wasDragged = drag.moved;
    const from = drag.from;
    clearDrag();
    if (wasDragged && targetSquare && targetSquare !== from) {
      const possible = gameRef.current.moves({ square: from, verbose: true }).find((move) => move.to === targetSquare);
      if (possible?.promotion) setPendingPromotion({ from, to: targetSquare, color: gameRef.current.turn() });
      else if (possible) commitMove(from, targetSquare);
      else if (squarePieces.has(targetSquare)) chooseSquare(targetSquare);
      else setSelected(from);
      return;
    }
    chooseSquare(targetSquare ?? from);
  }, [chooseSquare, clearDrag, commitMove, orientation, squarePieces]);

  const pointerCancel = useCallback(() => clearDrag(), [clearDrag]);

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const current = (event.target instanceof Element ? event.target.closest<HTMLElement>('[data-square]')?.dataset.square : undefined) as ChessSquare | undefined;
    const square = current ?? focused;
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    let next: ChessSquare | null = null;
    if (event.key === 'ArrowLeft') next = `${files[Math.max(0, file - 1)]}${rank}` as ChessSquare;
    if (event.key === 'ArrowRight') next = `${files[Math.min(7, file + 1)]}${rank}` as ChessSquare;
    if (event.key === 'ArrowUp') next = `${files[file]}${Math.min(8, rank + 1)}` as ChessSquare;
    if (event.key === 'ArrowDown') next = `${files[file]}${Math.max(1, rank - 1)}` as ChessSquare;
    if (next) {
      event.preventDefault();
      setFocused(next);
      boardRef.current?.querySelector<HTMLElement>(`[data-square="${next}"]`)?.focus();
    } else if (event.key === 'Escape') {
      setSelected(null);
      setPendingPromotion(null);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      chooseSquare(square);
    }
  }, [chooseSquare, focused]);

  useEffect(() => () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
  }, []);

  return (
    <div className="board-wrap">
      <div
        className="chessboard"
        ref={boardRef}
        role="grid"
        aria-label="Chess board"
        aria-rowcount={8}
        aria-colcount={8}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerCancel}
        onContextMenu={(event) => event.preventDefault()}
        onSelect={(event) => event.preventDefault()}
        onKeyDown={handleKeyDown}
      >
        <div className="board-grid" role="presentation">
          {squares.map((square, index) => {
            const piece = squarePieces.get(square);
            const move = legalTargets.get(square);
            return (
              <BoardSquare
                key={square}
                square={square}
                displayRank={Math.floor(index / 8)}
                displayFile={index % 8}
                piece={piece}
                selected={selected === square}
                legal={Boolean(move)}
                capture={Boolean(move && piece)}
                lastMove={lastMove?.from === square || lastMove?.to === square}
                checked={checkedSquare === square}
                focused={focused === square}
              />
            );
          })}
        </div>
        <div className="piece-layer" aria-hidden="true">
          {pieces.map((piece) => {
            const file = piece.square.charCodeAt(0) - 97;
            const rank = Number(piece.square[1]) - 1;
            const x = orientation === 'white' ? file : 7 - file;
            const y = orientation === 'white' ? 7 - rank : rank;
            const translatedX = `${x * 100}%`;
            const translatedY = `${y * 100}%`;
            const transform = draggedPiece === piece.id && dragOffset
              ? `translate3d(calc(${translatedX} + ${dragOffset.x}px), calc(${translatedY} + ${dragOffset.y}px), 0)`
              : `translate3d(${translatedX}, ${translatedY}, 0)`;
            return <Piece key={piece.id} id={piece.id} color={piece.color} type={piece.type} square={piece.square} dragging={draggedPiece === piece.id} styleTransform={transform} onPointerDown={() => undefined} />;
          })}
        </div>
      </div>
      {notice && <p className="board-notice" role="status">{notice}</p>}
      {pendingPromotion && (
        <div className="promotion-backdrop" role="presentation">
          <div className="promotion-card" role="dialog" aria-modal="true" aria-labelledby="promotion-title">
            <p id="promotion-title">Choose a promotion</p>
            <div className="promotion-options">
              {promotionChoices.map((type) => (
                <button key={type} type="button" className={`promotion-choice piece--${pendingPromotion.color === 'w' ? 'white' : 'black'}`} onClick={() => commitMove(pendingPromotion.from, pendingPromotion.to, type)} aria-label={`Promote to ${promotionNames[type]}`}>
                  <svg viewBox="0 0 100 100" aria-hidden="true"><use href={`#piece-${type}`} /></svg>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
