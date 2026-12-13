# Rocket Changelog

Git history for `https://github.com/s-kunwar/rocket.git` (branch `main`),
newest first. Add an entry here in the same commit that makes the change.

## (this commit) — Fix dungeon persistence: write-through, no debounce

- Live test: forged dungeon vanished by the next new tab (welcome screen
  again). Root cause: GraphHost persisted through a 500ms `setTimeout`
  debounce; MV3 service-worker termination killed the timer before the
  flush. Same bug affected graph events, plans, and node unlocks.
- Fix: awaited write-through on every mutation, tick-coalesced chained
  writes, lazy load in dungeon getters, `onSuspend` flush safety net.
  Regression test added (17 tests total). See Decisions D14.

## 565545c — Add newtab error boundary and defensive dungeon rendering

- Pasted console dump showed a React render crash in the newtab bundle but
  the copy lost the error-message line. Added an error boundary logging
  `[Rocket NewTab] Render error: <message>` with a recoverable fallback UI,
  defensive defaults in `DungeonNodeView`, and shape validation of loaded
  dungeon records.

## 1bc41fd — Fix dead UI: render pet immediately, strip manifest BOM

- Content script rendered only after background round-trips + page
  extraction; any slow/failing step left a blank page ("loaded but no
  feature works, no bunny, dead UI" — first live test report).
- Fix: render immediately on mount (before any await), wrap
  `pageUnderstanding.start()` in try/catch, tolerate BOM when parsing the
  character manifest, strip the UTF-8 BOM from the generated
  `characters/rabbit/manifest.json`, `SpritePet` draws a 🐰 placeholder
  until assets load, content entry logs `[Rocket]` errors to the page
  console.
- See Decisions D7 in [03-DECISIONS.md](./03-DECISIONS.md).

## 2686a81 — Fix manifest CSP: remove insecure blob: worker-src

- Chrome rejected the extension: `Insecure CSP value "blob:" in directive
  'worker-src'`.
- Fix: `worker-src 'self'` (the PCM worklet loads from the extension URL).
- See Decisions D8.

## 9abbe8f — Fix manifest: Chrome allows max 4 commands

- Chrome rejected the extension: "Too many shortcuts specified for
  'commands': The maximum is 4."
- Fix: removed the 5th command (`open-notebook`, Alt+Shift+N); notebook
  remains reachable via the tablet flow. Removed the dead background
  handler case and the README shortcut row.
- See Decisions D8.

## 6391c2d — Rocket v0.1: all-in-extension redesign of Bunny (root commit)

The complete from-scratch rebuild in the sibling `rocket/` folder. The
original Bunny repo was not modified. 167 files, ~13k insertions.

**Stack:** Chrome MV3 + React 19 + TypeScript (strict) + esbuild. No local
server — all provider calls run in the background service worker behind a
single `ProviderCoordinator` (concurrency cap 3, in-flight dedupe, 5-min
cache, priority queue, 60s 429 backoff with ≤2 retries, sequential model
fallback). Keys in `chrome.storage.local`; offline mock providers when no
keys are set.

**Features delivered:**

- Companion pet (29 sprite states, shadow DOM, drag/click, idle life) and
  chat panel with starter prompts and collapsible long replies.
- Page understanding (headings/text/elements/forms/dialogs/errors/video,
  sensitive-field flagging, MutationObserver re-extraction).
- Agent loop with all 30 actions, Zod validation, confirmation policy,
  framework-aware typing, CDP trusted input, bounded steps (6/page,
  14 across navigations).
- Proactive hint engine (struggle signals, escalating levels, idle pause).
- Voice: offscreen document, 16kHz AudioWorklet capture, Deepgram Flux
  STT streaming, ElevenLabs/Deepgram TTS playback, barge-in, echo
  suppression, browser-speech fallback. Background creates the offscreen
  document on demand and relays the `voice` port.
- Bunny-owned board: local depth-layer diagram layout with content-sized
  viewport (replaces the rigid Excalidraw canvas); pan/zoom/fit, node click.
- Tablet & notebook: board window (Excalidraw or Rocket notebook page),
  secondary-display aware, 600ms ink-watch loop with pause/stall judging
  via Gemini vision.
- Video watch-along: Supadata transcripts/chapters, chapter picking,
  understanding notes, playback control actions.
- Dungeon Mode (new): New Tab progression map forged from goals, sparring
  battles with score-parsed completion, prerequisite unlocking, spaced
  repetition (1/3/7/21 days), local learner graph in IndexedDB.
- Learner graph + plans + misconceptions (single-writer GraphHost,
  debounced writes), parent view, character maker (local pixelization +
  vision region naming), onboarding, popup settings/keys, export/import v1.
- Context menus (explain/summarize/read-aloud/hint) and 4 keyboard shortcuts.

**Assets:** Bunny sprites/UI/fonts/icons/demo-pages copied into
`extension/public/` and `demo-pages/`; rabbit `manifest.json` generated
(29 states, 128px frames — initially with a UTF-8 BOM, fixed in 1bc41fd).

**Verification at v0.1:** `npm run typecheck` clean, `npm run build`
produces complete `extension/dist`, 16 vitest tests pass (sketch layout,
coordinator dedupe/cache, graph-host dungeon generation + export/import).

**Known gaps carried forward:** no agent-side live Chrome verification;
sprite strip dimensions to eyeball; content-side learner stub; export
conversation history empty; heuristic sparring scores. Details in
[06-DEVELOPMENT.md](./06-DEVELOPMENT.md).
