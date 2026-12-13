import { useEffect, useState } from 'react';
import type { Seat } from '../game/types';
import { displayedRemainingMs, formatClock } from '../game/clock';
import type { RoomSnapshot } from '../game/types';

interface ClockProps {
  seat: Seat;
  snapshot: RoomSnapshot;
  serverNowOffset: number;
  isYou: boolean;
}

export function Clock({ seat, snapshot, serverNowOffset, isYou }: ClockProps) {
  const remainingMs = seat === 'white' ? snapshot.whiteMs : snapshot.blackMs;
  const [display, setDisplay] = useState(() => displayedRemainingMs({ remainingMs, turnStartedAt: snapshot.turnStartedAt }, Date.now(), serverNowOffset));
  const isActive = snapshot.status === 'active' && snapshot.activeSeat === seat;

  useEffect(() => {
    let frame = 0;
    let lastUpdate = 0;
    const tick = (time: number) => {
      if (time - lastUpdate >= 250 || lastUpdate === 0) {
        setDisplay(displayedRemainingMs({ remainingMs, turnStartedAt: snapshot.turnStartedAt }, Date.now(), serverNowOffset));
        lastUpdate = time;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [remainingMs, snapshot.turnStartedAt, serverNowOffset]);

  return (
    <span className={`room-clock${isActive ? ' is-active' : ''}${display === 0 && remainingMs !== null ? ' is-zero' : ''}`} aria-label={`${seat === 'white' ? 'White' : 'Black'} clock${isYou ? ', your clock' : ''}`} aria-live="off">
      {formatClock(display)}
    </span>
  );
}
