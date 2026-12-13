# Rocket Features

Parity target: every Bunny feature, unchanged in spirit, plus Dungeon Mode.
This doc describes what each feature does, where it lives, and how it behaves.

## 1. Companion pet (the Bunny sprite)

- A pixel bunny rendered on a `<canvas>` inside a shadow-DOM host
  (`#rocket-companion-host`, bottom-right, `pointer-events:none` except on
  the pet/panel themselves so pages stay fully clickable).
- 29 animation states (`idle`, `listening`, `thinking`, `speaking`,
  `confused`, `celebrate`, `wave`, `hop`, `sleepy`, `panic`, `aha`, `dive`,
  `dragged`, `land`, `settle`, `hole_*`, `from_*`, `to_*`, idle variants).
  Sprites are single-frame 128×128 PNGs per state in
  `extension/public/characters/rabbit/rabbit_<state>.png`, described by
  `manifest.json` (`frameWidth/Height: 128`, `frames: 1` per state).
- `SpritePet.tsx` plays frames via `requestAnimationFrame`, draws a mouth
  overlay while speaking with audio, supports drag (with click-vs-drag
  disambiguation) and click-to-toggle-panel, respects reduced-motion, and
  draws a 🐰 placeholder until the manifest/sprite loads.
- Idle life: every 15s there's a chance to switch to an idle variant
  (`idle_flick`/`idle_tap`/`idle_watch`) for 2s.
- Clicking the pet toggles the chat panel. Keyboard: Alt+Shift+P.

## 2. Chat panel

- Header (title, voice toggle, close), scrollable conversation, input form.
- Empty state offers starter prompts ("Summarize this page", "Find the
  sign-in button", "Give me a hint").
- Long assistant replies (>300 chars) collapse with a "More" expander.
- Status line shows transient states ("Thinking…", live interim transcript).
- Conversation persists per tab (session store, capped at 40 turns) and
  restores on reload.

## 3. Page understanding

- Extracts a `PageSummary` from any page: URL/title, headings, visible text
  (≤120k chars; script/style/hidden/iframe content excluded), up to 120
  interactive elements with stable ids and state (disabled, checked,
  aria-expanded…), forms, dialogs, error/success messages, current text
  selection, viewport/scroll, quiz and PDF detection, and the first `<video>`
  element if present.
- Password/sensitive fields are detected and flagged so the agent never
  reads or fills them.
- Re-extracts on DOM mutations (filtered), scroll, and resize (debounced
  300ms), notifying the agent loop and proactive engine.

## 4. Agent actions (30)

The LLM returns one `AgentAction` at a time; the loop executes and verifies.

- **Communication:** `speak` (with task type: chat/hint/explanation/
  encouragement/celebration), `explain`, `ask_user`, `ask_confirmation`,
  `finish`, `observe`.
- **Page interaction:** `highlight`, `point_to`, `click`, `double_click`,
  `right_click`, `hover`, `drag`, `focus`, `type` (framework-aware native
  setters), `clear`, `select`, `press_enter`, `scroll`, `scroll_to`,
  `navigate`, `open_tab`, `switch_tab`, `go_back`, `wait`.
- **Media/board:** `sketch` (diagram plan → Board), `video` (play/pause/
  seek/rate/chapter), `screenshot`, `trusted_click`/`trusted_type` (CDP
  real input when synthetic events fail).
- **Safety:** `policy.ts` + Zod schemas decide which actions need explicit
  user confirmation (shown as a bubble with Yes/No) and which are forbidden
  outright (passwords, payments, destructive submits). The loop is bounded:
  6 steps per page, 14 across navigations; pending loops resume after
  navigation.

## 5. Proactive hints

- `SignalTracker` watches clicks (repeated, on disabled controls), failed
  actions, validation errors, incorrect attempts, time on problem, URL
  oscillation, dead ends, and hesitation.
- `ProactiveEngine` escalates: quiet → question → bubble → speech, with
  cooldowns and a "I'm good" decline that suppresses hints for that page.
- Pauses automatically when the browser goes idle (`chrome.idle`), resumes
  on activity.

## 6. Voice mode

- Toggle via panel mic button or Alt+Shift+V. Streaming STT (Deepgram Flux)
  with interim results shown live; final transcripts become chat turns.
- Barge-in: saying "stop"/"wait"/"hold on" interrupts speech; echo
  suppression ignores transcripts that match Rocket's recent speech.
- TTS: ElevenLabs streaming PCM if configured, else Deepgram, else browser
  `speechSynthesis`. Spoken replies can be disabled in settings.
- Typed fallback always works; mic denial degrades to a status message, not
  an error state. Audio runs in the offscreen document — pages never get
  mic access.

## 7. Board (Bunny-owned canvas) — replaces Excalidraw

The original Excalidraw integration was rigid: fixed small canvas, diagrams
squeezed, Bunny couldn't reliably read the writing. Rocket's board fixes
this structurally:

- The LLM emits a `DiagramPlan` (nodes + connections, capped at 36 nodes).
- `layoutDiagram` (in `shared/src/sketch.ts`) computes depth layers from
  the connection graph, assigns x/y per layer, and derives the viewport
  from the content bounds — **the canvas sizes to the task**.
- `Board.tsx` renders nodes/edges on `<canvas>`, auto-fits to its container,
  supports pan/zoom and node click (clicking a node asks Rocket about it),
  and badges partial plans (`complete: false` while streaming chunks merge
  via `mergeDiagramPlans`).

## 8. Tablet & notebook (handwriting watch)

- Alt+Shift+T (or `tablet.open`) opens a board window — Excalidraw by
  default, or Rocket's own notebook page (`notebook.html`: ruled canvas,
  pen color/size, clear) with `useNotebook`.
- The window opens on the secondary display when one exists.
- `TabletManager` screenshots the board every 600ms, hashes frames, and
  when ink pauses (2.5s) or stalls (15s) sends the frame (+ task-tab
  screenshot/context) to the vision provider for an ink judgement
  (`solved`, feedback lines). Judgements surface in the companion; a solve
  records a `step_completed` graph event.
- `notebook.read` reads a full notebook page on demand.

## 9. Video watch-along

- Detects the page `<video>`; fetches transcripts/chapters (Supadata) for
  YouTube lessons, picks chapters from natural-language requests
  ("take me to the part about…"), and produces understanding notes.
- `video` actions control playback (play/pause/seek/rate/chapter) from
  chat or voice.

## 10. Dungeon Mode (New Tab) — new in Rocket

The New Tab page is a retro Mario-style progression map instead of a blank
page. Every new tab is a fast active-recall battle.

- **Forge a dungeon:** enter learning goals → `dungeon.generate` builds a
  linear path (first node available, each node prerequisites the previous,
  boss last) with grid x/y positions and staggered `spacedRepetitionDue`
  dates.
- **Map:** pannable/zoomable SVG connections + node cards showing mastery
  bars, attempts, best score, and "review due" badges.
- **Sparring:** pick a node → Rocket (as rival) asks targeted questions and
  debate-style counterarguments via `agent.decide` against a synthetic
  page; you defend your reasoning in chat. Score is parsed from replies;
  ≥80% or 4 rounds completes the node, unlocks prerequisites, and records
  graph events (mastery up/down, misconceptions).
- **Spaced repetition:** `nextReview` schedules revisits at 1/3/7/21 days
  by mastery; due nodes are badged on the map. The local learner graph
  remembers weak spots across weeks.
- Header keeps clock/greeting/search so the page stays useful as a new tab.

## 11. Learner graph & memory

- Per-concept state: attempts, correct, struggles, mastery (0–1),
  last exposure, spaced-repetition due date.
- Misconceptions and diagnostics (sessions, hints, steps completed/failed,
  last active) tracked alongside.
- Plans (multi-step learning plans with per-step status/evidence) stored
  with full event history.
- Single-writer `GraphHost` in the background; debounced IndexedDB writes.

## 12. Character maker ("Become")

- Camera capture or image upload → local pixelization (downscale to 128px,
  color quantization — no API needed for the pixel art itself) →
  `character.paint` asks vision to name regions → saved as
  `rocket.customCharacter` in storage and usable as the companion sprite.

## 13. Parent view

- Read-only dashboard page: diagnostics cards, per-concept mastery bars,
  misconception list, dungeon and plan lists. Data comes from
  `graph.get` / `dungeon.list` / `plan.list`.

## 14. Settings, keys, onboarding, popup

- **Onboarding** (auto-opens on install): intro → mic permission → optional
  API keys → done. Skippable; mock mode works with no keys.
- **Popup:** feature toggles (proactive help, spoken replies, trusted
  input, reduced motion…), API-key form (password inputs; OpenRouter,
  Deepgram, ElevenLabs + voice id, Gemini, Supadata), export/import.
- **Export/import:** one JSON file (v1) with learner graph, dungeons,
  plans, settings, custom character — move memory between devices.
  Conversation history is currently exported as an empty array (known gap).

## 15. Context menus & shortcuts

- Right-click selection: Explain / Summarize / Read aloud / Hint — opens the
  panel and runs the prompt.
- Shortcuts (Chrome allows max 4): Alt+Shift+P panel, Alt+Shift+V voice,
  Alt+Shift+D Dungeon Mode, Alt+Shift+T tablet.

## 16. Offline / mock mode

With no keys configured every provider falls back to local mocks: chat,
hints, summaries, diagrams, sparring, and dungeon flow all work offline
with canned responses. This is the demo path and the zero-config path.
