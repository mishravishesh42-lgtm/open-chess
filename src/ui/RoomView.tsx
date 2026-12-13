import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import type { JoinedRoom, MoveSubmission, RoomSnapshot, Seat } from '../game/types';
import { measureServerOffset } from '../game/clock';
import { oppositeSeat, isStaleRevision } from '../net/room-state';
import type { RoomAction, RoomActionName, RoomEvent } from '../net/contracts';
import { joinRoom, refreshRealtimeToken, sendRoomAction, subscribeToRoom } from '../net/room-client';
import { Board } from './Board';
import { Clock } from './Clock';
import './Room.css';

interface RoomViewProps {
  joined: JoinedRoom;
  onLeave: () => void;
}

function currentSeatName(seat: Seat): string { return seat === 'white' ? 'White' : 'Black'; }
function controlLabel(control: RoomSnapshot['timeControl']): string { return control === 'unlimited' ? 'Unlimited' : control; }

function buildAction(
  type: RoomActionName,
  room: RoomSnapshot,
  playerToken: string,
  actionId: string,
  extra: { move?: MoveSubmission; accept?: boolean } = {},
): RoomAction {
  const base = {
    room_code: room.code,
    player_token: playerToken,
    action_id: actionId,
    expected_revision: room.revision,
    expected_ply: room.ply,
  };
  if (type === 'move') {
    if (!extra.move) throw new Error('A move is required.');
    return { ...base, type, move: extra.move };
  }
  if (type === 'draw_response' || type === 'rematch_response') {
    return { ...base, type, accept: extra.accept ?? false };
  }
  return { ...base, type };
}

function ConnectionStatus({ connected, lastSeenAt }: { connected: boolean; lastSeenAt: number | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const age = lastSeenAt === null ? Number.POSITIVE_INFINITY : now - lastSeenAt;
  const reconnecting = !connected && age < 60_000;
  const status = connected ? 'Online' : reconnecting ? 'Opponent reconnecting…' : 'Opponent left';
  return <span className={`player-connection${connected ? ' is-online' : ' is-offline'}`}><i aria-hidden="true" />{status}</span>;
}

function moveText(move: RoomSnapshot['moves'][number], index: number): string {
  return `${String(Math.floor(index / 2) + 1).padStart(2, '0')}${index % 2 === 0 ? ' · ' : ' … '}${move.san}`;
}

export function RoomView({ joined, onLeave }: RoomViewProps) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot>(joined.room);
  const snapshotRef = useRef(joined.room);
  const credentialsRef = useRef(joined.credentials);
  const [seat, setSeat] = useState<Seat>(joined.credentials.seat);
  const [serverNowOffset, setServerNowOffset] = useState(joined.serverNow - Date.now());
  const [connection, setConnection] = useState<'connected' | 'reconnecting' | 'offline'>('reconnecting');
  const [toast, setToast] = useState('');
  const [pendingResign, setPendingResign] = useState(false);
  const [pendingLeave, setPendingLeave] = useState(false);
  const [moveDrawerOpen, setMoveDrawerOpen] = useState(false);
  const resubscribeLock = useRef(false);
  const lastSwapRevision = useRef(-1);
  const movePending = useRef<string | null>(null);

  const setCurrentSnapshot = useCallback((next: RoomSnapshot, allowEqual = false) => {
    setSnapshot((current) => {
      if (!allowEqual && isStaleRevision(current.revision, next.revision)) return current;
      snapshotRef.current = next;
      return next;
    });
  }, []);

  const resync = useCallback(async () => {
    if (resubscribeLock.current) return;
    resubscribeLock.current = true;
    try {
      const refreshed = await joinRoom(snapshotRef.current.code);
      credentialsRef.current = refreshed.credentials;
      setSeat(refreshed.credentials.seat);
      setServerNowOffset(refreshed.serverNow - Date.now());
      setCurrentSnapshot(refreshed.room, true);
      refreshRealtimeToken(refreshed.credentials.accessToken);
      setConnection('connected');
    } catch {
      setConnection('offline');
    } finally {
      resubscribeLock.current = false;
    }
  }, [setCurrentSnapshot]);

  const handleEvent = useCallback((event: RoomEvent) => {
    const current = snapshotRef.current;
    const sameRevisionHeartbeat = event.type === 'room_state'
      && event.snapshot.revision === current.revision
      && (event.snapshot.whiteLastSeenAt ?? 0) >= (current.whiteLastSeenAt ?? 0)
      && (event.snapshot.blackLastSeenAt ?? 0) >= (current.blackLastSeenAt ?? 0);
    setCurrentSnapshot(event.snapshot, sameRevisionHeartbeat);
    if (event.type === 'move_rejected') {
      setCurrentSnapshot(event.snapshot, true);
      setToast(event.message || 'The room changed. Your board is up to date.');
    }
    if (event.type === 'move_accepted' && event.action_id === movePending.current) {
      movePending.current = null;
    }
    if (event.type === 'player_left' && event.left_seat !== credentialsRef.current.seat) {
      setToast('Your opponent left the room. Their seat stays reserved briefly.');
    }
    if (event.type === 'rematch_response' && event.accepted && event.colors_swapped && event.snapshot.revision > lastSwapRevision.current) {
      lastSwapRevision.current = event.snapshot.revision;
      setSeat((current) => {
        const next = oppositeSeat(current);
        credentialsRef.current = { ...credentialsRef.current, seat: next };
        return next;
      });
      setToast('Rematch accepted. Colors have switched.');
    }
  }, [setCurrentSnapshot]);

  const updateFromReply = useCallback((reply: Awaited<ReturnType<typeof sendRoomAction>>, sentAt: number) => {
    const receivedAt = Date.now();
    if (typeof reply.server_now === 'number') setServerNowOffset(measureServerOffset(reply.server_now, sentAt, receivedAt));
    if (reply.snapshot) setCurrentSnapshot(reply.snapshot, reply.type === 'move_rejected');
    if (reply.credentials) {
      credentialsRef.current = reply.credentials;
      setSeat(reply.credentials.seat);
      refreshRealtimeToken(reply.credentials.accessToken);
    }
    if (reply.type === 'move_rejected') {
      movePending.current = null;
      setToast(reply.message || 'That move was not accepted. The board has been restored.');
    }
    if (reply.type === 'rematch_response' && reply.snapshot && reply.snapshot.revision > lastSwapRevision.current && reply.credentials) {
      lastSwapRevision.current = reply.snapshot.revision;
      setToast('Rematch accepted. Colors have switched.');
    }
  }, [setCurrentSnapshot]);

  const performAction = useCallback(async (type: RoomActionName, extra: { move?: MoveSubmission; accept?: boolean } = {}, actionId = crypto.randomUUID()) => {
    const current = snapshotRef.current;
    const request = buildAction(type, current, credentialsRef.current.playerToken, actionId, extra);
    const sentAt = Date.now();
    try {
      const reply = await sendRoomAction(request);
      updateFromReply(reply, sentAt);
      return reply;
    } catch (error) {
      if (type === 'move' || type === 'heartbeat') await resync();
      const message = type === 'move' ? 'Move not accepted. The board is being refreshed.' : error instanceof Error ? error.message : 'Connection interrupted.';
      setToast(message);
      return null;
    }
  }, [resync, updateFromReply]);

  useEffect(() => {
    let mounted = true;
    const subscription = subscribeToRoom(
      joined.room.code,
      joined.credentials.accessToken,
      handleEvent,
      (status) => {
        if (!mounted) return;
        if (status === 'connected') {
          setConnection('connected');
          void performAction('heartbeat');
        } else if (status === 'error') {
          setConnection('reconnecting');
        } else {
          setConnection('offline');
        }
      },
    );
    const heartbeat = window.setInterval(() => { void performAction('heartbeat'); }, 20_000);
    const clockSync = window.setInterval(() => {
      if (snapshotRef.current.status === 'active' && snapshotRef.current.timeControl !== 'unlimited') void performAction('clock_sync');
    }, 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') void resync(); };
    document.addEventListener('visibilitychange', onVisible, { passive: true });
    return () => {
      mounted = false;
      window.clearInterval(heartbeat);
      window.clearInterval(clockSync);
      document.removeEventListener('visibilitychange', onVisible);
      void subscription.unsubscribe();
    };
  }, [handleEvent, joined.room.code, joined.credentials.accessToken, performAction, resync]);

  const onMove = useCallback((move: Move, fen: string) => {
    const current = snapshotRef.current;
    if (current.status !== 'active' || current.activeSeat !== credentialsRef.current.seat || movePending.current !== null) return;
    const actionId = crypto.randomUUID();
    movePending.current = actionId;
    const optimisticMove: RoomSnapshot['moves'][number] = {
      from: move.from,
      to: move.to,
      ...(move.promotion ? { promotion: move.promotion } : {}),
      san: move.san,
      fen,
      ply: current.ply + 1,
      at: Date.now() + serverNowOffset,
    };
    const nextOptimistic: RoomSnapshot = {
      ...current,
      fen,
      moves: [...current.moves, optimisticMove],
      revision: current.revision,
      ply: current.ply + 1,
      activeSeat: oppositeSeat(credentialsRef.current.seat),
      turnStartedAt: Date.now() + serverNowOffset,
      drawOfferedBy: null,
    };
    snapshotRef.current = nextOptimistic;
    setSnapshot(nextOptimistic);
    void performAction('move', { move: { from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) } }, actionId);
  }, [performAction, serverNowOffset]);

  const copyText = useCallback(async (value: string, success: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setToast(success);
    } catch {
      setToast('Copy is unavailable in this browser. Select the room code to copy it.');
    }
  }, []);

  const shareInvite = useCallback(async () => {
    const url = `${window.location.origin}/r/${snapshotRef.current.code}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Play chess with me', text: `Join my Open Chess room ${snapshotRef.current.code}`, url });
        setToast('Invite shared.');
      } catch (error) {
        if (error instanceof Error && error.name !== 'AbortError') await copyText(url, 'Invite link copied.');
      }
      return;
    }
    await copyText(url, 'Invite link copied.');
  }, [copyText]);

  const requestLeave = async () => {
    setPendingLeave(false);
    await performAction('player_left');
    onLeave();
  };

  const handleKeyboard = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLElement && event.target.matches('input,button,select,textarea,[contenteditable="true"]')) return;
    if (event.key.toLowerCase() === 'u' && snapshot.status === 'active') {
      event.preventDefault();
      setPendingResign(true);
    }
    if (event.key.toLowerCase() === 'r' && snapshot.status === 'finished') {
      event.preventDefault();
      void performAction('rematch_offer');
    }
  };

  const opponentSeat = oppositeSeat(seat);
  const lastSeenAt = opponentSeat === 'white' ? snapshot.whiteLastSeenAt : snapshot.blackLastSeenAt;
  const opponentConnected = opponentSeat === 'white' ? snapshot.whiteConnected : snapshot.blackConnected;
  const ownClock = seat === 'white' ? snapshot.whiteMs : snapshot.blackMs;
  const game = new Chess(snapshot.fen);
  const checkMessage = game.isCheck() && snapshot.status === 'active' ? `${currentSeatName(game.turn() === 'w' ? 'white' : 'black')} is in check.` : '';
  const waitingForOpponent = snapshot.status === 'waiting';
  const resultLabel = snapshot.result === 'draw'
    ? `Draw — ${snapshot.resultReason ?? 'game ended'}`
    : snapshot.result ? `${currentSeatName(snapshot.result as Seat)} wins — ${snapshot.resultReason ?? 'game ended'}` : '';
  const moveItems = snapshot.moves.map((move, index) => moveText(move, index));
  const shareCopy = async () => copyText(snapshot.code, 'Room code copied.');

  return (
    <div className="room-view" onKeyDown={handleKeyboard}>
      <main className="game-layout room-layout">
        <section className="board-column" aria-label="Chess match">
          <PlayerCard seat={opponentSeat} you={false} snapshot={snapshot} offset={serverNowOffset} connected={opponentConnected} lastSeenAt={lastSeenAt} />
          <Board key={snapshot.code} initialFen={snapshot.fen} orientation={seat} canMove={snapshot.status === 'active' && snapshot.activeSeat === seat} onMove={onMove} />
          <PlayerCard seat={seat} you snapshot={snapshot} offset={serverNowOffset} connected connection={connection} lastSeenAt={seat === 'white' ? snapshot.whiteLastSeenAt : snapshot.blackLastSeenAt} />
        </section>
        <aside className="side-panel room-panel">
          <div className="room-panel-title">
            <div><p className="eyebrow">{snapshot.status === 'active' ? controlLabel(snapshot.timeControl) : snapshot.status === 'waiting' ? 'ROOM READY' : 'GAME OVER'}</p><h1>{snapshot.status === 'active' ? 'Your game.' : snapshot.status === 'waiting' ? 'Waiting for a friend.' : 'Well played.'}</h1></div>
            <span className={`connection-badge connection-badge--${connection}`}><i aria-hidden="true" />{connection === 'connected' ? 'Live' : connection === 'reconnecting' ? 'Reconnecting' : 'Offline'}</span>
          </div>
          <section className="invite-card" aria-label="Room invite">
            <div className="invite-code-row"><div><span className="field-label">ROOM CODE</span><strong className="invite-code">{snapshot.code}</strong></div><button className="small-button" type="button" onClick={() => void shareCopy()}>Copy code</button></div>
            <button className="invite-share" type="button" onClick={() => void shareInvite()}><span>Copy invite link</span><span aria-hidden="true">↗</span></button>
          </section>
          {waitingForOpponent ? (
            <div className="status-card room-status"><span className="status-dot" /><span>Waiting for opponent — share this code.</span></div>
          ) : snapshot.status === 'active' ? (
            <div className="status-card room-status"><span className="status-dot" /><span>{checkMessage || (snapshot.activeSeat === seat ? 'Your move.' : 'Opponent to move.')}</span></div>
          ) : (
            <div className="status-card room-status room-status--result"><span className="status-dot" /><span>{resultLabel}</span></div>
          )}
          {snapshot.drawOfferedBy && snapshot.drawOfferedBy !== seat && snapshot.status === 'active' && <div className="offer-card"><p>Your opponent offers a draw.</p><div><button type="button" className="small-button" onClick={() => void performAction('draw_response', { accept: true })}>Accept</button><button type="button" className="small-button" onClick={() => void performAction('draw_response', { accept: false })}>Decline</button></div></div>}
          {snapshot.drawOfferedBy === seat && <p className="offer-copy">Draw offer sent. Waiting for a response.</p>}
          {snapshot.rematchOfferedBy && snapshot.rematchOfferedBy !== seat && snapshot.status === 'finished' && <div className="offer-card"><p>Your opponent wants a rematch.</p><div><button type="button" className="small-button" onClick={() => void performAction('rematch_response', { accept: true })}>Rematch</button><button type="button" className="small-button" onClick={() => void performAction('rematch_response', { accept: false })}>Not now</button></div></div>}
          {snapshot.rematchOfferedBy === seat && <p className="offer-copy">Rematch offer sent. Waiting for a response.</p>}
          {snapshot.status === 'finished' && !snapshot.rematchOfferedBy && <button className="button button--primary rematch-button" type="button" onClick={() => void performAction('rematch_offer')}>Offer a rematch <span aria-hidden="true">↻</span></button>}
          <section className="desktop-moves move-panel" aria-label="Move list">
            <MoveList items={moveItems} />
          </section>
          <details className="mobile-moves move-panel" open={moveDrawerOpen} onToggle={(event) => setMoveDrawerOpen(event.currentTarget.open)}>
            <summary>Moves <span>{snapshot.moves.length}</span></summary>
            <MoveRows items={moveItems} />
          </details>
          <div className="room-actions">
            {snapshot.status === 'active' && !snapshot.drawOfferedBy && <button type="button" className="room-action" onClick={() => void performAction('draw_offer')}>Offer a draw</button>}
            {snapshot.status === 'active' && <button type="button" className="room-action room-action--danger" onClick={() => setPendingResign(true)}>Resign <kbd>U</kbd></button>}
            <button type="button" className="room-action" onClick={() => setPendingLeave(true)}>Leave room</button>
          </div>
          <p className="keyboard-hint">Keyboard: arrows to focus · Enter to move · Esc to deselect · U to resign</p>
        </aside>
      </main>
      {toast && <div className="room-toast" role="status">{toast}<button type="button" aria-label="Dismiss notice" onClick={() => setToast('')}>×</button></div>}
      {pendingResign && <ConfirmDialog title="Resign this game?" body="The other player will win by resignation." confirmLabel="Resign" onCancel={() => setPendingResign(false)} onConfirm={() => { setPendingResign(false); void performAction('resign'); }} />}
      {pendingLeave && <ConfirmDialog title="Leave this room?" body="Your seat stays reserved briefly in case you reconnect." confirmLabel="Leave room" onCancel={() => setPendingLeave(false)} onConfirm={() => void requestLeave()} />}
      {ownClock === 0 && snapshot.status === 'active' && <span className="sr-only" role="status">Your displayed clock reached zero. The server is confirming the result.</span>}
    </div>
  );
}

function PlayerCard({ seat, you, snapshot, offset, connected, connection, lastSeenAt }: { seat: Seat; you: boolean; snapshot: RoomSnapshot; offset: number; connected: boolean; connection?: 'connected' | 'reconnecting' | 'offline'; lastSeenAt: number | null }) {
  const lastMove = snapshot.moves.at(-1);
  const currentLastSeen = you ? snapshot[seat === 'white' ? 'whiteLastSeenAt' : 'blackLastSeenAt'] : lastSeenAt;
  const isConnected = you ? connection === 'connected' : connected;
  return (
    <div className={`player-card${snapshot.activeSeat === seat ? ' player-card--active' : ''}`}>
      <span className={`avatar ${seat === 'white' ? 'avatar--light' : 'avatar--dark'}`} aria-hidden="true">{seat === 'white' ? 'W' : 'B'}</span>
      <div className="player-meta"><strong>{you ? 'You' : 'Opponent'}</strong><span>{currentSeatName(seat)}{lastMove && lastMove.ply === snapshot.ply ? ` · ${lastMove.san}` : ''}</span></div>
      {!you && snapshot.status === 'active' && <ConnectionStatus connected={isConnected} lastSeenAt={currentLastSeen} />}
      {you && connection && <span className={`player-connection${connection === 'connected' ? ' is-online' : ' is-offline'}`}><i aria-hidden="true" />{connection === 'connected' ? 'Online' : connection === 'reconnecting' ? 'Reconnecting' : 'Offline'}</span>}
      <Clock seat={seat} snapshot={snapshot} serverNowOffset={offset} isYou={you} />
    </div>
  );
}

function MoveList({ items }: { items: string[] }) {
  return <><div className="section-heading"><h2>Moves</h2><span>{items.length}</span></div><MoveRows items={items} /></>;
}

function MoveRows({ items }: { items: string[] }) {
  return items.length === 0
    ? <p className="empty-copy">Moves will appear here.</p>
    : <ol className="move-list">{items.map((move, index) => <li key={`${index}-${move}`}>{move}</li>)}</ol>;
}

function ConfirmDialog({ title, body, confirmLabel, onCancel, onConfirm }: { title: string; body: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="dialog-backdrop">
      <div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-copy">
        <p className="eyebrow">ARE YOU SURE?</p>
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-copy">{body}</p>
        <div className="dialog-actions"><button type="button" className="small-button" onClick={onCancel}>Keep playing</button><button type="button" className="small-button small-button--danger" onClick={onConfirm}>{confirmLabel}</button></div>
      </div>
    </div>
  );
}
