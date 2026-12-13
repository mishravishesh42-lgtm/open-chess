# Open Chess

A browser-only, responsive chess room app built with React 18, Vite, strict TypeScript, `chess.js`, and Supabase Postgres/Realtime/Edge Functions. Guests create or join a two-player room using a six-character code; no account or install is required.

> **Implementation status:** the source is published at [github.com/mishravishesh42-lgtm/open-chess](https://github.com/mishravishesh42-lgtm/open-chess). The app has not been connected to a real Supabase project, the Edge Function has not been deployed/validated in Supabase's Deno runtime, and the full two-device game flow has not been tested. It is not yet a production deployment; no live play URL is available.

## Features in the current code

- Local chessboard with legal moves, promotion choice, castling, en passant, check indication, last-move highlight, pointer input, keyboard navigation, authored inline SVG pieces, and light/dark themes.
- Lobby for the specified time controls and host color choice; `/r/<CODE>` room deep links; code and invite sharing.
- Room component with server-synchronized clock display, move list, draw/resign/rematch/leave controls, optimistic move display, room revision guards, reconnect-token persistence, and heartbeat/resync logic.
- Server source that validates moves with `chess.js`, updates clocks on the server, applies revision-checked writes, stores hashed player tokens, issues room-scoped Realtime JWTs, and expires inactive rooms.
- Supabase RLS denies direct client access to room rows. Realtime uses a private room topic.

## Run locally

Requirements: Node.js 20.19+ or 22.12+, npm, and a Supabase project for live rooms.

```sh
npm ci
cp .env.example .env.local
# Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local
npm run dev
```

Open `http://localhost:3000`. Without the two browser-safe Supabase environment variables, the lobby and local board preview are available but room creation/join cannot work. Never put `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_JWT_SECRET` in a `VITE_` variable or browser bundle.

Useful commands:

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

## Environment variables

| Variable | Where it is used | Value |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Browser | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Browser | Supabase publishable/anon key; public by design and constrained by RLS |
| `SUPABASE_JWT_SECRET` | Edge Function only | Project JWT signing secret used to issue short-lived Realtime claims; configure with Supabase secrets, never in `.env.local`/Vercel |
| `SUPABASE_URL` | Edge Function | Provided by Supabase's Edge Function runtime |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Function only | Provided by Supabase's Edge Function runtime; must never be exposed to the browser |

`.env.example` contains placeholders only.

## Supabase setup

1. Create a Supabase project and install the Supabase CLI. Link the project to this folder with `supabase link --project-ref <project-ref>`.
2. Apply the migration: `supabase db push`. It creates `public.chess_rooms`, enables row-level security, grants mutations only to `service_role`, and installs the private Realtime topic read policy and cleanup function.
3. Configure the Edge Function signing secret using the JWT signing secret for the project: `supabase secrets set SUPABASE_JWT_SECRET='<project-jwt-signing-secret>'`. Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the function runtime.
4. Deploy the server function: `supabase functions deploy chess-room --no-verify-jwt`. This endpoint accepts guest-created player tokens, so the function performs its own room-token validation. Confirm the current Supabase CLI flags and project JWT configuration before deployment.
5. Add the project URL and publishable/anon key to `.env.local` for local testing. Enable private Realtime as required by the migration and verify RLS behavior with two independent browser profiles.
6. Configure a scheduled invocation of `public.cleanup_expired_chess_rooms()` if background deletion of expired rows is desired. Expiry is also checked when rooms are loaded; no external scheduler is configured by this source tree.

The Edge Function source is `supabase/functions/chess-room/index.ts`; migration is `supabase/migrations/202612130001_open_chess.sql`. The source uses Deno `npm:` imports. Deno and Supabase CLI were not present during this workspace's checks, so the function, migration, JWT signature, Supabase Realtime behavior, and RLS policies have **not** been deployed or runtime-validated here.

## Room message contract

HTTP requests to the `chess-room` Edge Function use JSON action objects; accepted state is broadcast on the private `open-chess:<CODE>` Realtime topic. The current implementation uses these event/action names:

- `create_room`: host chooses time control/color; server returns the generated code, seat, room snapshot, and signed Realtime token.
- `join_room`: claim an open seat or reclaim the caller's per-room `playerToken`; only two distinct seat tokens are allowed.
- `room_state`: full authoritative snapshot, including FEN, moves, revision, ply, clocks, seat presence timestamps, and result.
- `move`: `{from,to,promotion?}` plus `expected_revision`, `expected_ply`, and `action_id`; server replay-validates the move and compare-and-set writes the new state.
- `move_accepted` / `move_rejected`: accepted move snapshots are broadcast; errors carry a reason/message and current state where available. The client resyncs on rejected HTTP actions.
- `clock_sync`: server checks whether the active clock has expired and declares flag fall; clients interpolate display only from server timestamps.
- `heartbeat`: refreshes seat presence and signed Realtime token without advancing game revision.
- `draw_offer`, `draw_response`, `resign`, `rematch_offer`, `rematch_response`, `player_left`: guarded room actions. Accepted rematches reset the board and swap seat tokens/colors.

Mutating actions use an idempotency identifier and expected revision/ply; the room row is updated only if its revision still matches. The browser stores its random `playerToken` under a room-specific localStorage key. The server stores only its SHA-256 digest. Realtime JWTs include a signed room claim and expire after one hour; heartbeat replies refresh them.

> **Protocol validation outstanding:** the client and Edge Function have not yet been exercised against an actual Supabase project. In particular, verify Supabase's private Broadcast authorization and server-to-client payloads in a deployed staging project before treating the protocol as production-ready.

## Deploy frontend to Vercel

After a Supabase project is deployed and tested:

1. Import the repository into Vercel or run `vercel` from this directory.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as Vercel build environment variables.
3. Build command: `npm run build`; output directory: `dist`.
4. Configure SPA fallback/rewrite so `/r/<CODE>` serves `index.html` (for Vercel, a rewrite to `/` may be added in `vercel.json`). Verify a cold-load invite URL after deployment.
5. Redeploy after changing browser variables. Keep the service-role key and JWT secret exclusively in Supabase Edge Function secrets.

The public GitHub source repository is [github.com/mishravishesh42-lgtm/open-chess](https://github.com/mishravishesh42-lgtm/open-chess). No Supabase project or Vercel deployment/domain was available in this session; consequently there is no live play URL yet.

## Verification and measurements

Evidence collected in the project workspace (2026-12-13):

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass; strict project TypeScript check |
| `npm test` | Pass; 3 files, 14 tests |
| `npm run build` | Pass; Vite production build |
| Production JS bundle | 211.21 KB raw, **67.96 KB gzip** |
| Production CSS bundle | 21.92 KB raw, **5.27 KB gzip** |
| HTML entry | 2.94 KB raw, **1.10 KB gzip** |
| Source scan for `console.log`, `TODO`, `FIXME` | No matches in `src` or `supabase` |
| `npm audit` | Earlier Phase 1 check reported 0 vulnerabilities; not rerun after all Phase 2 dependencies/source changes |

The gzipped JS/CSS are below the specified 150 KB / 25 KB limits. These are build artifact sizes, not a measured cold-network transfer. No Lighthouse, FCP, TTI, CLS, 6x CPU interaction/frame, or Fast-3G measurements were run. No performance score is claimed.

## Acceptance matrix

The entries below distinguish executed checks from pending environment/device testing; no browser/device or live multiplayer result is inferred from a successful local build.

| Requirement | Result | Evidence / limitation |
| --- | --- | --- |
| Strict TypeScript, unit tests, production build | **Pass** | Commands and results above |
| Two devices / different networks / phone vs desktop | **Pending** | No Supabase project or deployed URL |
| Reload mid-game / airplane mode / 60-second seat reclaim | **Pending** | Helpers and reconnect path exist; no live two-client test |
| Chrome Android, Samsung Internet, Firefox Android | **Pending** | Not run on physical/emulated devices |
| iOS Safari 15+, Chrome iOS | **Pending** | Not run |
| Desktop Chrome, Edge, Firefox, Safari | **Pending** | Not run as a browser matrix |
| Viewports 320–1920 px, 100% / 150% zoom, landscape | **Pending** | Responsive CSS implemented; no viewport audit recorded |
| Castling, en passant, promotion/underpromotion; terminal draw rules | **Unit-test evidence only** | `src/game/rules.test.ts`; no live network-play verification |
| Server flag fall and displayed clock | **Pending** | Edge Function not deployed/runtime-tested |
| Lighthouse scores, FCP/TTI/CLS, 6x CPU frame budget | **Pending** | No measurement run |
| Dark/light screenshot evidence | **Pending** | Theme code exists; screenshots not captured |
| Public GitHub repo | **Pass** | [mishravishesh42-lgtm/open-chess](https://github.com/mishravishesh42-lgtm/open-chess), pushed on 2026-12-13 |
| Production URL | **Blocked / not done** | No Supabase project or Vercel deployment/domain context |

## Project layout

```text
src/game/                 chess types, clock math, outcomes, room-code helpers
src/net/                  Supabase client, room API, event contract, room-state helpers
src/ui/                   board, pieces, clocks, lobby, room controls, responsive CSS
supabase/migrations/      room schema, RLS, private Realtime policy, cleanup function
supabase/functions/       server-authoritative chess-room Edge Function
```
