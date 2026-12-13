# Open Chess — Product requirements

## Product and behavior

- Browser-only responsive React application; works from one URL on phones, tablets, and desktop. No native app, login, signup, email, spectator mode, bots, chat, ratings, ads, or tracking.
- Standard chess rules via `chess.js`: legal moves, turn order, check/checkmate, stalemate, both-side castling, en passant, promotion including underpromotion, threefold repetition, 50-move draw, and insufficient-material draw.
- Create or join a two-player room using a six-character uppercase unambiguous code from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. Invite URL `/r/<CODE>` auto-joins. Host chooses 1+0, 3+2, 5+0, 10+0, 15+10, or Unlimited and White/Black/Random; Random is default.
- Resign, offer/respond to draw, offer/respond to rematch with colors swapped, and leave-room actions. Room capacity is two. Rooms expire after two hours of inactivity. Seats remain reserved for 60 seconds after disconnect; show opponent-reconnecting status and permit silent token-based rejoin.
- Client move is optimistic; server is authoritative for legality, turn, clocks, result, and flag fall. Reconcile or roll back on acceptance/rejection. All actions carry unique IDs and increasing revision/ply guards; stale events are dropped. Client clock is interpolated from server timestamps, never authoritative. Increment is applied server-side.
- Persist room-scoped player token in localStorage. Reload/background recovery silently resumes a seat and fetches full state. Explicit states for waiting, invalid code, room full, opponent left/reconnecting, and game over.

## Fixed stack and non-goals

- React 18, Vite, strict TypeScript, `chess.js` on client and server, Supabase Postgres/Realtime/Edge Functions, Vercel frontend. Keep setup deployable with placeholder-only environment templates.
- Handwritten CSS only; no Tailwind, UI kit, component library, icon pack, animation library, web fonts, or external piece files. One authored inline SVG sprite `<symbol>/<use>` sheet under 25 KB using `currentColor`.
- No emoji in UI. Sound off/not implemented. No backdrop filter, full-screen blurred decoration, WebGL/3D, or external assets.

## Responsive and interaction requirements

- At widths below 900px use a single mobile-first lane: top bar, opponent, board (full width/max 560px), own player, collapsible move list. At 900px+ use board-left/side-panel-right, centered max width 1100px.
- Verify widths 320, 360, 390, 414, 768, 1024, 1280, 1440, 1920 px. No horizontal overflow or clipped controls. Landscape phone board fits without removing controls. Respect safe-area insets and mobile browser chrome (`100dvh` with fallback).
- Unified Pointer Events for touch/mouse/stylus; tap and drag both work, pointer cancellation snaps back, board-only `touch-action:none`, no long-press selection/context menu on board. Hover styling only on fine-pointer devices. Touch targets at least 44px.
- Keyboard: arrow navigation, Enter/Space select/move, Escape deselect, U confirmed resign, R rematch when game over. Board grid/squares have accessible names and visible focus. Reduced motion disables animations. Manual theme toggle persists, default follows system.

## Performance and accessibility

- Initial JS <150 KB gzip; CSS <25 KB gzip; cold transfer <400 KB; mobile Lighthouse performance/accessibility/best-practices >=90; desktop performance >=95; mobile FCP <1.8s, TTI <3.0s, CLS <0.05; interaction frame <16ms at 6x CPU throttle.
- CSS board of 64 squares; memoized square rendering; positioned pieces move by `translate3d`; no layout-thrashing read/write loop; clock display updates at 250ms without frequent intervals; reduce-motion respected.
- Contrast >=4.5:1, keyboard focus visible, 200% zoom readable, no disabled pinch zoom. PWA manifest and tiny shell-only service worker; do not cache realtime data.

## Test and delivery requirements

- Vitest coverage for promotion, en passant, castling rights, threefold, flag at zero, stale-event rejection, reconnect-seat reclaim, and pure clock math/state transitions.
- README documents local run, env vars, Supabase schema, realtime message contract, deploy setup, browser matrix, screenshots in light/dark, bundle/Lighthouse/TTI results. `.env.example` contains placeholders only; no secrets committed.
- Report every definition-of-done item as pass/fail/pending with evidence. Two-device, real-network, browser-matrix, target-hardware, and 6x throttle results must not be claimed unless actually exercised.
