import { useEffect, useMemo, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import { Board } from './ui/Board';
import { isValidRoomCode, normalizeRoomCode } from './game/room-code';
import { getGameOutcome } from './game/rules';
import type { ColorChoice, JoinedRoom, TimeControlId } from './game/types';
import { createRoom as createRoomRequest, joinRoom as joinRoomRequest } from './net/room-client';
import { RoomView } from './ui/RoomView';
import './styles/tokens.css';
import './styles/base.css';

const timeControls: { id: TimeControlId; label: string }[] = [
  { id: '1+0', label: '1+0' },
  { id: '3+2', label: '3+2' },
  { id: '5+0', label: '5+0' },
  { id: '10+0', label: '10+0' },
  { id: '15+10', label: '15+10' },
  { id: 'unlimited', label: 'Unlimited' },
];

function currentRoomCode(): string | null {
  const match = window.location.pathname.match(/^\/r\/([A-Za-z0-9]+)\/?$/);
  return match ? normalizeRoomCode(match[1] ?? '') : null;
}

function readTheme(): 'dark' | 'light' {
  const saved = localStorage.getItem('open-chess-theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function isSupabaseConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}

export default function App() {
  const [roomCode, setRoomCode] = useState<string | null>(() => currentRoomCode());
  const [theme, setTheme] = useState<'dark' | 'light'>(readTheme);
  const [practice, setPractice] = useState(false);
  const [timeControl, setTimeControl] = useState<TimeControlId>('5+0');
  const [colorChoice, setColorChoice] = useState<ColorChoice>('random');
  const [joinCode, setJoinCode] = useState('');
  const [notice, setNotice] = useState('');
  const [moveList, setMoveList] = useState<string[]>([]);
  const [position, setPosition] = useState('start');
  const [themeAnnouncement, setThemeAnnouncement] = useState('');
  const [joined, setJoined] = useState<JoinedRoom | null>(null);
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomError, setRoomError] = useState('');
  const backendReady = isSupabaseConfigured();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('open-chess-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!roomCode || joined?.room.code === roomCode) return;
    if (!isValidRoomCode(roomCode)) {
      setRoomError('That invite link does not contain a valid room code.');
      return;
    }
    if (!backendReady) {
      setRoomError('Live rooms are not connected yet. Add the Supabase settings described in the README.');
      return;
    }
    let active = true;
    setRoomBusy(true);
    setRoomError('');
    void joinRoomRequest(roomCode).then((result) => {
      if (active) setJoined(result);
    }).catch((error: unknown) => {
      if (active) setRoomError(error instanceof Error ? error.message : 'This room could not be opened.');
    }).finally(() => {
      if (active) setRoomBusy(false);
    });
    return () => { active = false; };
  }, [roomCode, backendReady, joined?.room.code]);

  useEffect(() => {
    const onPopState = () => {
      setRoomCode(currentRoomCode());
      setPractice(false);
    };
    window.addEventListener('popstate', onPopState, { passive: true });
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const game = useMemo(() => new Chess(position === 'start' ? undefined : position), [position]);
  const outcome = getGameOutcome(game);
  const gameState = outcome.over
    ? outcome.winner ? `${outcome.winner === 'white' ? 'White' : 'Black'} wins by ${outcome.reason}` : `Draw by ${outcome.reason}`
    : game.isCheck()
      ? `${game.turn() === 'w' ? 'White' : 'Black'} is in check`
      : `${game.turn() === 'w' ? 'White' : 'Black'} to move`;

  const onPracticeMove = (move: Move, fen: string) => {
    setPosition(fen);
    setMoveList((previous) => [...previous, `${move.color === 'w' ? 'White' : 'Black'} ${move.san}`]);
  };

  const openRoom = (code: string) => {
    const normalized = normalizeRoomCode(code);
    if (!isValidRoomCode(normalized)) {
      setNotice('Enter a valid six-character room code.');
      return;
    }
    window.history.pushState({}, '', `/r/${normalized}`);
    setRoomCode(normalized);
    setPractice(false);
    setJoined(null);
    setRoomError('');
    setNotice('');
  };

  const createRoom = async () => {
    if (!backendReady) {
      setNotice('Live rooms need a Supabase project to be connected. The setup guide is in the README.');
      return;
    }
    setNotice('');
    try {
      const created = await createRoomRequest(timeControl, colorChoice);
      window.history.pushState({}, '', `/r/${created.room.code}`);
      setRoomCode(created.room.code);
      setJoined(created);
      setPractice(false);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The room could not be created.');
    }
  };

  const startPractice = () => {
    window.history.pushState({}, '', '/');
    setRoomCode(null);
    setJoined(null);
    setPractice(true);
    setPosition('start');
    setMoveList([]);
    setNotice('Local board preview — moves stay on this device.');
  };

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setThemeAnnouncement(`${next === 'dark' ? 'Dark' : 'Light'} theme`);
    window.setTimeout(() => setThemeAnnouncement(''), 1200);
  };

  return (
    <div className={`app-shell ${practice || roomCode ? 'app-shell--game' : ''}`}>
      <header className="topbar">
          <a className="brand" href="/" onClick={(event) => { event.preventDefault(); window.history.pushState({}, '', '/'); setRoomCode(null); setJoined(null); setPractice(false); setNotice(''); }} aria-label="Open Chess home">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
          <span>Open Chess</span>
        </a>
        <div className="topbar-right">
          {roomCode && <span className="room-pill"><span className="status-dot" />Room <strong>{roomCode}</strong></span>}
          <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={theme === 'dark' ? 'M12 3v2m0 14v2M3 12h2m14 0h2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42m0-12.72-1.42 1.42m-9.88 9.88-1.42 1.42M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z' : 'M20.3 15.1A8.5 8.5 0 0 1 8.9 3.7 8.5 8.5 0 1 0 20.3 15.1Z'} /></svg>
          </button>
        </div>
      </header>
      <span className="sr-only" role="status" aria-live="polite">{themeAnnouncement}</span>

      {practice ? (
        <main className="game-layout practice-layout">
          <section className="board-column">
            <div className="player-card player-card--opponent">
              <span className="avatar avatar--dark" aria-hidden="true">B</span>
              <div className="player-meta"><strong>Black</strong><span>Local preview</span></div>
              <span className="preview-clock">—</span>
            </div>
            <Board key="local-preview" initialFen={position === 'start' ? undefined : position} onMove={onPracticeMove} />
            <div className="player-card player-card--you">
              <span className="avatar avatar--light" aria-hidden="true">W</span>
              <div className="player-meta"><strong>White</strong><span>Your board</span></div>
              <span className="preview-clock">—</span>
            </div>
          </section>
          <aside className="side-panel">
            <div className="panel-heading"><div><p className="eyebrow">BOARD PREVIEW</p><h1>Feel the board.</h1></div><button type="button" className="text-button" onClick={() => { setPractice(false); setPosition('start'); setMoveList([]); setNotice(''); }}>Back</button></div>
            <div className="status-card"><span className="status-dot" /><span>{gameState}</span></div>
            <section className="move-panel" aria-label="Moves played">
              <div className="section-heading"><h2>Moves</h2><span>{moveList.length}</span></div>
              {moveList.length === 0 ? <p className="empty-copy">Moves will appear here.</p> : <ol className="move-list">{moveList.map((move, index) => <li key={`${index}-${move}`}><span>{String(index + 1).padStart(2, '0')}</span>{move}</li>)}</ol>}
            </section>
            <p className="practice-note">This preview is local only; no opponent or clock is connected.</p>
          </aside>
        </main>
      ) : roomCode ? (
        joined ? <RoomView joined={joined} onLeave={() => { window.history.pushState({}, '', '/'); setRoomCode(null); setJoined(null); setRoomError(''); }} /> : (
          <main className="landing-shell room-loading">
            <p className="eyebrow">ROOM {roomCode}</p>
            <h1>{roomBusy ? 'Connecting to the room' : roomError ? 'Could not join this room' : 'Opening room'}</h1>
            <p className="lead">{roomBusy ? 'Rejoining your seat and syncing the board…' : roomError || 'Connecting securely to the room.'}</p>
            <button className="button button--secondary" type="button" onClick={() => { window.history.pushState({}, '', '/'); setRoomCode(null); setJoined(null); setRoomError(''); }}>Back to home</button>
          </main>
        )
      ) : (
        <main className="landing-shell">
          <div className="hero-copy">
            <p className="eyebrow"><span className="eyebrow-line" />CHESS, WITHOUT THE SETUP</p>
            <h1>Make a room.<br /><span>Meet at the board.</span></h1>
            <p className="lead">A quiet place for a proper game. Share a code, set the pace, and play.</p>
          </div>
          <div className="lobby-grid">
            <section className="lobby-card create-card" aria-labelledby="create-title">
              <div className="card-topline"><span className="card-index">01</span><span className="card-tag">HOST</span></div>
              <h2 id="create-title">Create a room</h2>
              <p className="card-copy">Choose a time. Your opponent joins with one code.</p>
              <label className="field-label" htmlFor="time-control">Time control</label>
              <select id="time-control" className="select-control" value={timeControl} onChange={(event) => setTimeControl(event.target.value as TimeControlId)}>
                {timeControls.map((control) => <option key={control.id} value={control.id}>{control.label}</option>)}
              </select>
              <fieldset className="color-picker">
                <legend className="field-label">Play as</legend>
                {(['random', 'white', 'black'] as const).map((choice) => <button key={choice} type="button" className={`color-choice${colorChoice === choice ? ' is-active' : ''}`} aria-pressed={colorChoice === choice} onClick={() => setColorChoice(choice)}>{choice[0]?.toUpperCase()}{choice.slice(1)}</button>)}
              </fieldset>
              <button className="button button--primary" type="button" onClick={createRoom}>Create a room <span aria-hidden="true">→</span></button>
            </section>
            <section className="lobby-card join-card" aria-labelledby="join-title">
              <div className="card-topline"><span className="card-index">02</span><span className="card-tag">JOIN</span></div>
              <h2 id="join-title">Have a code?</h2>
              <p className="card-copy">Enter the six letters your opponent sent you.</p>
              <label className="field-label" htmlFor="room-code">Room code</label>
              <input id="room-code" className="code-input" value={joinCode} maxLength={6} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="A B C D E F" aria-describedby="room-code-help" onChange={(event) => setJoinCode(normalizeRoomCode(event.target.value).slice(0, 6))} onKeyDown={(event) => { if (event.key === 'Enter') openRoom(joinCode); }} />
              <span id="room-code-help" className="field-hint">Letters and numbers; no O, 0, I, or 1.</span>
              <button className="button button--secondary" type="button" onClick={() => openRoom(joinCode)} disabled={!joinCode}>Join room <span aria-hidden="true">→</span></button>
            </section>
          </div>
          {notice && <p className="inline-notice" role="status">{notice}</p>}
          {!backendReady && <p className="setup-note"><span className="setup-note-mark" aria-hidden="true">i</span><span>Live rooms need a Supabase project. The README includes the setup steps.</span></p>}
          <div className="landing-footer">
            <span>Play with someone, anywhere.</span>
            <button type="button" className="quiet-link" onClick={startPractice}>Try the board controls <span aria-hidden="true">↗</span></button>
          </div>
        </main>
      )}
    </div>
  );
}
