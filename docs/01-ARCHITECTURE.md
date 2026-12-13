# Rocket Architecture

## One-paragraph summary

Rocket is a single Chrome MV3 extension with **no server**. Four runtime
contexts cooperate: a **background service worker** (all provider calls,
storage, sessions, learner graph), a **content script** per webpage (page
understanding, agent loop, companion UI in shadow DOM), an **offscreen
document** (microphone + audio playback, which service workers cannot do),
and **extension pages** (popup, onboarding, newtab/Dungeon Mode, parent
view, become/character-maker, notebook). Shared contracts live in
`shared/src/` and are bundled into every context by esbuild.

## Runtime contexts and their files

### Background service worker — `extension/src/background/`

Entry: `index.ts`. Owns all state that must survive page navigations and be
shared across tabs.

| File | Responsibility |
|------|----------------|
| `index.ts` | Init, context menus, keyboard commands, tab lifecycle, idle handling, and the full `chrome.runtime.onMessage` router (see message catalog below). Also creates the offscreen document on demand and relays the `voice` port. |
| `provider-coordinator.ts` | The single gateway for every external API call. Concurrency cap 3, in-flight dedupe, 5-min response cache, priority queue, 60s global backoff on 429/quota (max 2 retries), per-request timeout race, metrics. See [05-PROVIDERS.md](./05-PROVIDERS.md). |
| `providers/openai-llm.ts` | OpenAI-compatible chat provider (fetch, no SDK). Sequential model fallback. Implements decide/intervene/continueDiagram/plan/judge/extract/pickChapter/analyzeVideo. |
| `providers/deepgram-stt.ts` / `deepgram-tts.ts` | WebSocket STT (Flux v2) and TTS (speak v1) providers. |
| `providers/elevenlabs-tts.ts` | Streaming fetch TTS (PCM). |
| `providers/gemini-vision.ts` | Gemini `generateContent` vision: ink judging, notebook reading, character region naming. Falls back to mock on failure. |
| `providers/supadata-transcript.ts` | YouTube transcript + chapters via Supadata. |
| `providers/mock.ts` | Offline mock implementations of every provider. Used when no API key is configured, so the extension is fully usable with zero keys. |
| `session-manager.ts` | Per-tab sessions in `chrome.storage.session` (`rocket.sessions`): conversation (capped at 40 turns), panel state, pending agent loops that survive navigation, proactive pause on idle. Also exports `defaultLearner()`. |
| `graph-host.ts` | Single-writer owner of the learner graph, dungeons, and plans in IndexedDB (debounced 500ms writes). Handles `PlanEvent`s, generates dungeons from goals, computes spaced-repetition dates, export/import. |
| `storage/indexed-db.ts` | `IndexedDBStorage` implementing the `StorageProvider` interface over DB `rocket-db`, store `keyval`. |
| `screenshot-manager.ts` | `chrome.tabs.captureVisibleTab` wrapper (format/quality/maxWidth options). |
| `trusted-input-manager.ts` | CDP input via `chrome.debugger` (real mouse/keyboard events) for actions that synthetic DOM events can't perform. |
| `handoff-manager.ts` | Kid/parent/board jump records so state follows the user across windows (e.g., task tab → tablet board). |
| `tablet-manager.ts` | Opens the board window (Excalidraw or `notebook.html`), secondary-display aware, 600ms screenshot loop with frame hashing; judges ink on pause (2.5s) or stall (15s) via the vision provider. |

### Content script — `extension/src/content/`, `page-understanding/`, `actions/`, `agent/`, `proactive/`, `voice/`

Injected into every `http(s)` page at `document_idle` (isolated world).

| File | Responsibility |
|------|----------------|
| `content/index.ts` | Entry. Guards against double-mount (`#rocket-companion-host`), constructs `CompanionController`, registers the runtime message listener (`companion.toggle`, `companion.contextMenu`, `voice.toggle`, `agent.resumeLoop`, `settings.update`). |
| `content/controller.ts` | Composition root. Mounts the shadow-DOM host, **renders immediately** (before any await — see Decisions), then loads settings/manifest/session, starts page understanding, wires agent loop + proactive engine + voice controller, handles confirmations, idle animations, and all UI state. |
| `page-understanding/index.ts` | DOM extraction → `PageSummary`: headings, text (≤120k chars, hidden/script/style excluded), ≤120 interactive elements with stable registry ids, forms, dialogs, errors/successes, selection, video element, quiz/PDF detection. `MutationObserver` + scroll/resize → debounced re-extraction. Sensitive fields (passwords etc.) are flagged, never read. |
| `actions/policy.ts` | Action safety policy: which actions need user confirmation, which are forbidden (e.g., submitting passwords/payment). |
| `actions/executor.ts` | Executes all 30 `AgentAction`s: click/type (framework-aware via native value setters so React/Vue controlled inputs update), scroll, navigate, video control, sketch (diagram), speak/explain/ask, etc. |
| `actions/overlay.ts` | Highlight ring drawn on the target element + `rocket:act` DOM event. |
| `agent/loop.ts` | Bounded agent loop: max 6 steps per page, 14 across navigations. Sends `AgentInput` to background, executes returned actions, verifies by re-extracting the page, asks for confirmation via `rocket:confirm-request` events. |
| `proactive/engine.ts` | `SignalTracker` (repeated clicks, failed actions, hesitation, dead ends…) + `ProactiveEngine` with escalating levels (quiet → question → bubble → speech), cooldowns, and decline handling. Pauses when the browser is idle. |
| `voice/controller.ts` | Content-side voice state machine (`idle/listening/speaking/processing/error`). Sends `voice.start`/`tts.speak` to background, connects the `voice` port for transcripts/levels, echo suppression (ignores transcripts matching recent speech), stop-word barge-in ("stop", "wait"…), browser `speechSynthesis` fallback. |

### Offscreen document — `extension/src/offscreen/`

`offscreen.html` + `index.ts` + `pcm-worklet.ts`. Created lazily by the
background (`chrome.offscreen.createDocument`, reason `USER_MEDIA`) the
first time voice is needed; one document serves all tabs.

- Mic capture via `getUserMedia` → `AudioContext` at 16kHz → AudioWorklet
  (`pcm-processor`) → Float32 PCM → streamed to Deepgram Flux over WebSocket.
- Transcript/level/error events go back over the `voice` port (relayed by
  the background to the originating content script).
- TTS playback: ElevenLabs streaming PCM (preferred when configured) or
  Deepgram speak WebSocket; chunks buffered (≥2) then played through a
  24kHz `AudioContext`. Browser `speechSynthesis` is the last-resort fallback.
- Handles both port messages and runtime messages (`voice.start`,
  `voice.stop`, `tts.speak`, `tts.interrupt`).

### Extension pages — `extension/src/{popup,onboarding,newtab,parent,become,notebook}/`

Each is a React app bundled by esbuild with a static HTML shell.

| Page | File | Purpose |
|------|------|---------|
| Popup | `popup/index.tsx` | Status toggles, API-key form (password inputs), export/import buttons. |
| Onboarding | `onboarding/index.tsx` | 4-step first-run setup: intro, mic permission, keys, done. Opened automatically on install. |
| New Tab (Dungeon Mode) | `newtab/index.tsx` | Overrides `chrome://newtab`. Clock/greeting/search header, goal-forging UI, pannable/zoomable Mario-style dungeon map, sparring panel. See [02-FEATURES.md](./02-FEATURES.md). |
| Parent view | `parent/index.tsx` | Diagnostics cards, concept mastery bars, misconceptions, dungeon/plan lists. |
| Become (character maker) | `become/index.tsx` | Camera/upload → local pixelization (128px, color quantization) → `character.paint` → saves custom character to storage. |
| Notebook | `notebook/index.tsx` | Drawable ruled canvas (pen color/size, clear). Opened by the tablet manager as the handwriting surface Rocket watches. |

### Shared code — `shared/src/`

Bundled into every context via the `@shared/*` esbuild alias (and vitest
alias for tests). Contains only contracts and pure logic — no
`chrome.*` APIs — so it is unit-testable in Node.

- `types.ts` — all interfaces (see [04-DATA-MODEL.md](./04-DATA-MODEL.md)).
- `schemas.ts` — Zod schemas for validating LLM output + `requiresConfirmation` / `isForbidden` policy helpers.
- `providers.ts` — provider interfaces.
- `sketch.ts` — `layoutDiagram` (depth-layer auto-layout + viewport sizing), `describeDiagramPlan`, `parseDiagramPlanChunk`, `mergeDiagramPlans`.
- `logger.ts` — scoped logger (`log("name")`) with secret redaction.

## Message catalog (content/page → background)

All messages are `{ type, payload }` and answered with
`{ ok, data?, error? }`. The router is the switch in
`background/index.ts` `handleMessage`.

| Type | Handler |
|------|---------|
| `agent.decide` / `agent.intervene` / `agent.continueDiagram` | ProviderCoordinator LLM calls |
| `steps.plan` / `steps.judge` | Plan generation / step judging |
| `extract.concepts` | Concept extraction from page text |
| `video.pickChapter` / `video.analyze` / `video.transcript` | Video companion |
| `ink.judge` / `notebook.read` | Vision (tablet/notebook) |
| `character.paint` | Vision region naming for character maker |
| `session.get/update/addTurn/recordAction/startLoop/clearLoop/handoff` | SessionManager |
| `graph.get/recordEvent/upsertConcept` | GraphHost |
| `dungeon.get/list/generate/updateNode` | GraphHost dungeons |
| `plan.get/list/save` | GraphHost plans |
| `screenshot.capture` | ScreenshotManager |
| `trustedInput.execute` | TrustedInputManager (CDP) |
| `tablet.open/close` | TabletManager |
| `settings.get/update/getSecrets/updateSecrets` | SettingsManager (secrets update re-initializes providers) |
| `export.data` / `import.data` | GraphHost export/import (v1) |
| `voice.start/stop`, `tts.speak/interrupt` | Forwarded to the offscreen document (created on demand) |
| `health` | Provider metrics + active LLM name |

Background → content messages: `companion.toggle`, `companion.contextMenu`,
`voice.toggle`, `agent.resumeLoop`, `tablet.judgement`.
Content-internal DOM events: `rocket:confirm-request` / `rocket:confirm-result`,
`rocket:act`.

## Build pipeline — `extension/build.mjs`

- esbuild bundles each entry (`background`, `content`, `offscreen`,
  `pcm-worklet`, `onboarding`, `popup`, `newtab`, `parent`, `become`,
  `notebook`) to `extension/dist/<name>.js`, ESM, target `chrome116`,
  minified in production, sourcemaps in dev (`--watch`/`--dev`).
- `@shared` alias → `../shared/src`.
- Copies `manifest.json`, all of `public/` (characters, ui, scene, icons,
  fonts), and the HTML shells (`onboarding.html`, `popup.html`,
  `newtab.html`, `parent.html`, `become.html`, `offscreen.html`,
  `notebook.html`) into `dist/`.
- `dist/` is gitignored; the loadable extension is `extension/dist`.

## Manifest essentials — `extension/manifest.json`

- MV3, `minimum_chrome_version: 116`, background service worker (module).
- Permissions: `storage, activeTab, tabs, scripting, debugger, offscreen,
  contextMenus, topSites, favicon, system.display, idle`; host `<all_urls>`.
- `chrome_url_overrides.newtab` → Dungeon Mode.
- **Exactly 4 commands** (Chrome's hard limit): Alt+Shift+P companion,
  Alt+Shift+V voice, Alt+Shift+D dungeon, Alt+Shift+T tablet.
- CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self';
  worker-src 'self'` (no `blob:` — Chrome rejects it; the worklet loads
  from the extension URL).
- Web-accessible resources: `characters/*, ui/*, fonts/*, icons/*` (the
  content script loads sprites/fonts from pages via `chrome.runtime.getURL`).

## Data flow (one chat turn)

1. User types in the panel → `CompanionController.handleUserInput`.
2. Controller ensures a fresh `PageSummary` (page-understanding), computes
   struggle signals (proactive tracker), appends the turn to the session.
3. `AgentLoop.run` sends `AgentInput` → background `agent.decide` →
   `ProviderCoordinator` (dedupe/cache/queue) → LLM provider.
4. LLM returns an `AgentDecision` (validated against Zod schemas in
   `shared/src/schemas.ts`); the loop executes actions via the executor,
   confirming sensitive ones with the user, verifying by re-extraction.
5. `speak` actions animate the pet and (if enabled) go through voice TTS.
6. Results are recorded back to the session and, for learning events, to
   the learner graph via `graph.recordEvent`.
