# Open Chess — Architecture and design

## Product shape

A browser-only, responsive two-player chess room app. One React/Vite client serves mobile and desktop. Chess rules are enforced locally for immediate interaction and independently by the Supabase Edge Function before state changes are committed. Supabase Postgres stores rooms and game state; Supabase Realtime carries room updates. No accounts, spectators, analytics, ads, chat, or third-party UI/font libraries.

## Stack and boundaries

- React 18 + Vite + strict TypeScript; hand-written CSS; `chess.js` on client and Edge Function.
- Supabase Postgres + Realtime + Edge Functions for authoritative game state. The repo contains SQL, function source, and `.env.example`; project URL, anon key, service-role key, JWT secret, and deployment credentials remain external placeholders.
- Vercel is the intended frontend host. Supabase is the intended backend. The Manus Preview is for development only and is not represented as a Vercel deployment.
- Inline authored SVG `<symbol>` sprites, system fonts, no external asset or font network requests.
- PWA-lite service worker caches same-origin application shell/assets only; it never caches Supabase requests or game data.

## Architecture

`src/game/` contains chess adapters, room/time-control types, and pure clock/room-code helpers. `src/net/` contains typed Supabase client, edge-function actions, room subscription, and reconnect persistence. `src/ui/` contains the lobby, board, SVG sprite consumer, clocks, room panel, move list, and dialogs. `supabase/migrations/` defines the schema and policies. `supabase/functions/chess-room/` validates and commits room actions. All mutations carry an action ID and expected monotonic revision/ply; database compare-and-set prevents concurrent stale writes. The server timestamps turns and applies increments/flag fall. Client state is optimistic and rolls back on rejected actions.

## Visual design

- **Design Movement:** quiet modern clubroom, grounded in crisp editorial chess notation rather than a generic gaming dashboard.
- **Core Principles:** calm hierarchy; generous board focus; touch-first controls; precise, low-motion feedback.
- **Color Philosophy:** warm charcoal and parchment communicate focus without visual glare; muted green is reserved for primary actions and the active clock; the board uses classic sage and ivory. Light mode reverses the interface surfaces while preserving the board palette.
- **Layout Paradigm:** a narrow single-column match lane on phones that expands into a centered board-and-sidebar composition at desktop widths.
- **Signature Elements:** understated room-code capsule; subtle last-move square wash; thin inset board keyline.
- **Interaction Philosophy:** direct manipulation with equivalent tap, drag, and keyboard paths; all essential actions remain available without hover.
- **Animation:** only brief 140ms transform transitions and 120ms capture fades; no layout-affecting animation; reduced-motion disables transitions.
- **Typography System:** system UI stack only; compact tabular numerals for clocks and room code; restrained weight contrast.
- **Brand Essence:** chess rooms for people who want a real game without setup; composed, clear, welcoming.
- **Brand Voice:** short and human. Examples: “Make a room. Meet at the board.” / “Waiting for your opponent — share this code.”
- **Wordmark & Logo:** custom two-square board mark paired with a clean text wordmark; no external icon or font assets.
- **Signature Brand Color:** soft sage `#6FA870`.

## Performance and verification assumptions

The app will be build-checked, unit-tested, bundle-measured, and checked for route/asset behavior in this environment. Real Lighthouse scores and device/browser results require the deployed Vercel/Supabase build and target hardware. They will be reported as measured only after an actual run; otherwise marked pending/unverified. No performance number is fabricated.
