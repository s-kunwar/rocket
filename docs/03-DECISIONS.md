# Rocket Design Decisions

Each decision records context, the choice made, alternatives rejected, and
consequences. New agents: if you want to reverse one of these, read the
"rejected" column first — most were considered deliberately.

## D1. All-in-extension; no local server

- **Context:** Bunny ran a local Node HTTP/WebSocket server on port 8787
  that proxied all provider calls. Users had to start it, keep it running,
  and debug port/process issues; it was the top source of setup friction
  and timeouts.
- **Decision:** All provider calls run directly from the extension's
  background service worker via `fetch`/WebSocket. Keys live in
  `chrome.storage.local`.
- **Rejected:** (a) Keep the server — rejected by the user explicitly
  ("user should not run commands", "plug-and-play"). (b) Hosted proxy —
  costs money, needs accounts; user budget is $0.
- **Consequences:** One-click install (build + load unpacked). Keys never
  leave the browser except to the providers themselves. CORS is a non-issue
  from extension contexts with `<all_urls>` host permission. The service
  worker must stay lean (no long-lived sockets except via offscreen).

## D2. Single ProviderCoordinator for all API traffic

- **Context:** Free tiers rate-limit aggressively (429s). Bunny fanned out
  parallel calls (multiple models, diagram continuation chains, vision +
  LLM simultaneously across tabs), so big prompts exhausted quota instantly
  while small ones were fine.
- **Decision:** One coordinator in the background, shared by all tabs:
  - Max 3 concurrent requests.
  - In-flight dedupe by `type + payload` key (identical concurrent calls
    share one promise).
  - 5-minute response cache (same key scheme).
  - Priority queue: `decide`/`intervene` = 10, STT/TTS = 8, vision = 6,
    transcript = 4, default = 5.
  - On 429/quota errors: 60s global backoff (`rateLimitUntil`), request
    re-queued with exponential delay, max 2 retries.
  - Per-request timeout race (LLM default 15s from config).
  - Metrics (`totalRequests`, successes, failures, rate-limited, latency,
    tokens, last error) exposed via the `health` message.
- **Rejected:** Per-tab queues (defeats the purpose — limits are per-key,
  not per-tab). Parallel model racing (burns quota 3×). Client-side SDKs
  (heavier, harder to intercept/dedupe).
- **Consequences:** Bursts are smoothed; identical multi-tab prompts cost
  one call. Free-tier quotas can still exhaust — the coordinator reduces
  waste, it cannot create quota. Diagram layout moved client-side (D4) to
  remove the worst continuation-call chains.

## D3. Bunny-owned canvas board instead of Excalidraw

- **Context:** The Excalidraw feature was broken in practice: Bunny couldn't
  reliably see/read screen writing, couldn't draw properly, the canvas was
  rigid and not resizable, and big flow diagrams were squeezed into a small
  fixed canvas.
- **Decision:** Rocket owns the board. The LLM emits a structured
  `DiagramPlan`; `layoutDiagram` computes depth layers and a content-sized
  viewport locally; `Board.tsx` renders on `<canvas>` with pan/zoom/fit.
- **Rejected:** Fixing the Excalidraw integration (screenshot-reading is
  inherently unreliable and token-expensive; canvas sizing is Excalidraw's,
  not ours).
- **Consequences:** Deterministic layout, zero vision tokens for diagrams,
  canvas always fits the task. Excalidraw remains available as the *tablet*
  surface (human handwriting), where a free-form canvas is the point — but
  machine-drawn diagrams never go there.

## D4. Local diagram layout; no continuation-call chains

- **Context:** Bunny generated diagrams via repeated LLM continuation calls,
  each a rate-limit risk.
- **Decision:** One LLM call produces nodes/connections JSON; layout,
  chunk-merging (`parseDiagramPlanChunk`, `mergeDiagramPlans`), and
  viewport sizing are pure local functions in `shared/src/sketch.ts`.
  Partial plans render immediately with a "partial" badge.
- **Consequences:** Diagram cost is one call regardless of size (≤36 nodes).

## D5. Dungeon Mode on the New Tab page

- **Context:** User wanted every new tab to become a fast active-recall
  battle: a minimalist page becomes a retro Mario-style progression map
  built from initial learning goals; revisits use spaced repetition +
  upsolving; Bunny is a sparring rival asking targeted questions and
  debate counterarguments; a lightweight local DB remembers prior weeks
  and weak spots.
- **Decision:** `chrome_url_overrides.newtab` → Dungeon Mode page. Goals →
  `GraphHost.generateDungeonFromGoals` (linear path, boss last, staggered
  review dates). Sparring reuses `agent.decide` with a synthetic
  `PageSummary`; score parsed from the reply; ≥80% or 4 rounds completes a
  node and unlocks prerequisites. `nextReview`: 1/3/7/21 days by mastery.
- **Rejected:** A separate dashboard page (new tabs are the highest-frequency
  surface; the user explicitly wanted the new-tab takeover). A separate
  quiz engine (sparring via the existing agent path keeps one LLM surface).
- **Consequences:** Zero new provider surface; dungeon state is just more
  learner-graph data. Score parsing from free-form replies is heuristic —
  acceptable for v1, revisit if it misfires.

## D6. Voice in an offscreen document

- **Context:** Service workers can't use `getUserMedia` or play audio
  reliably; content scripts shouldn't hold the mic.
- **Decision:** Lazy-created offscreen document (`USER_MEDIA` reason) owns
  mic capture (16kHz AudioWorklet PCM), Deepgram STT streaming, and TTS
  playback. Background creates it on first voice use and relays the `voice`
  port between content script and offscreen document.
- **Consequences:** One offscreen doc serves all tabs. Barge-in and echo
  suppression live in the content-side `VoiceController`. Typed fallback is
  always available.

## D7. Render-first mount (dead-UI fix)

- **Context:** First live test: extension loaded but UI was dead — no pet,
  no voice. Root causes: the controller rendered only after awaiting
  background round-trips and page extraction, and the generated character
  `manifest.json` had a UTF-8 BOM that could break `res.json()`.
- **Decision:** Render immediately after creating the React root, before
  any await; wrap `pageUnderstanding.start()` in try/catch; strip BOMs when
  parsing the manifest (and removed the BOM from the file itself);
  `SpritePet` draws a placeholder until assets load; content entry logs
  init failures to the page console as `[Rocket]`.
- **Consequences:** The pet is visible even if the background is slow or
  page extraction fails. Rule for future agents: **never gate first paint
  on an await.**

## D8. Manifest constraints learned the hard way

- Chrome allows **max 4 commands** — the 5th (`open-notebook`) made the
  whole extension fail to load. Notebook is reached via the tablet flow.
- Chrome rejects **`blob:` in CSP** (`worker-src 'self' blob:` failed to
  load). The PCM worklet loads from the extension URL, so `'self'` suffices.
- Both fixes are committed; don't reintroduce either.

## D9. Mock providers as the zero-config default

- **Context:** User budget $0; demo must work great with no keys.
- **Decision:** Every provider interface has a mock implementation
  (`providers/mock.ts`). With no key configured, the coordinator uses
  mocks: chat/hints/summaries/diagrams/sparring all function offline.
- **Consequences:** Onboarding can be skipped entirely. Mocks also serve as
  the test doubles for coordinator tests.

## D10. Keys in `chrome.storage.local`, never in env/code

- **Context:** Bunny used a server `.env`. In an all-extension design there
  is no server env.
- **Decision:** `SettingsManager` stores secrets under
  `rocket.providerConfig` in `chrome.storage.local`; the popup form uses
  password inputs; the shared logger redacts secret-looking strings.
  `.env.example` documents this and holds no real values.
- **Consequences:** Keys are per-browser-profile. Export/import includes
  settings so a setup can move devices. Never log `getSecrets()` output.

## D11. TypeScript strictness: `noUncheckedIndexedAccess`

- **Context:** `tsconfig.json` enables strict mode + `noUncheckedIndexedAccess`,
  which caused ~30 initial type errors (array indexing returns `T | undefined`).
- **Decision:** Keep the strictness; fix with `??` defaults, optional
  chaining, and non-null assertions only where an invariant truly holds
  (e.g., dungeon node sequencing). Tests were written against the *real*
  APIs after discovering mismatches (node field is `type`, not `kind`;
  `generateDungeonFromGoals(goals: string[])`; `exportAll`/`importAll`).
- **Consequences:** Typecheck is a meaningful gate. Don't relax the flag.

## D12. Original Bunny repo is read-only reference

- Assets (sprites, UI art, fonts, demo pages) were copied from Bunny into
  `rocket/extension/public/` and `rocket/demo-pages/`. Bunny itself is
  never modified. If a feature's exact behavior is unclear, read Bunny's
  `ARCHITECTURE.md`/`FEATURES.md`/`server/src/agent/openai.ts` — from the
  Bunny folder, read-only.

## D14. Write-through persistence; never debounce in a service worker

- **Context:** First live Dungeon Mode test: forging a dungeon showed the
  map, but the next new tab showed the welcome screen again — the dungeon
  was gone. Root cause: `GraphHost` persisted via a 500ms `setTimeout`
  debounce. MV3 service workers are ephemeral; Chrome terminates the worker
  once the message handler settles, killing the pending timer before
  `flushWrites` ran. The same bug silently dropped graph events, plan
  saves, and node unlocks.
- **Decision:** All GraphHost mutations write through to IndexedDB
  immediately (awaited). `scheduleWrite` coalesces only within the same
  tick (chained write passes). Dungeon getters lazily `load()` for
  worker-restart safety. Background also flushes on
  `chrome.runtime.onSuspend` as a safety net.
- **Rule for future agents:** never gate persistence (or first paint, D7)
  on a timer in the service worker. If it must survive, await it before
  responding.
- **Regression test:** `graph-host.test.ts` — "persists dungeons
  immediately so they survive a worker restart" (fresh GraphHost over the
  same store must see the dungeon with no timer wait).

## D13. Git workflow

- New repo in the sibling `rocket/` folder; remote
  `https://github.com/s-kunwar/rocket.git`, branch `main`.
- Commit after each major change; push immediately. Include the
  Co-authored-by trailer. `extension/dist/` is gitignored (build output).
