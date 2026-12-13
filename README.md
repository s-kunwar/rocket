# Rocket

A Chrome learning-companion extension. Rocket is a from-scratch redesign of the
Bunny extension with the same features and characters, but a simpler stack:
**everything runs inside the extension** — no local server to start, no extra
processes. One build, load unpacked, done.

## Why the redesign

- **No server.** All provider calls (LLM, speech-to-text, text-to-speech,
  vision, transcripts) happen directly from the extension's background service
  worker. Keys live in `chrome.storage.local`, never in code or logs.
- **Rate-limit friendly.** A single `ProviderCoordinator` shared across all
  tabs caps concurrency at 3, dedupes identical in-flight requests, caches
  responses for 5 minutes, prioritizes interactive requests (chat/hints over
  background vision), and backs off for 60s on 429/quota errors with at most
  2 retries. Diagram layout is computed locally instead of burning extra
  continuation calls.
- **Bunny-owned board.** The old Excalidraw integration couldn't size its
  canvas to the task. Rocket's board auto-lays-out diagram nodes by depth and
  sizes the viewport to the content, so big flow diagrams are never squeezed
  into a small fixed canvas.
- **Dungeon Mode.** The New Tab page is a retro progression map built from
  your learning goals. Each node is a sparring battle: Rocket asks targeted
  questions and counterarguments; you defend your reasoning. Spaced
  repetition schedules revisits (1/3/7/21 days by mastery), and weak spots
  are remembered locally across weeks.

## Install

Prerequisites: Node.js 18+ (only needed to build; the extension itself needs
nothing running).

```powershell
npm install
npm run build
```

Then in Chrome:

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select the `extension/dist` folder

That's it — no server, no terminal left running. On first install Rocket
opens a short onboarding page (mic permission + optional API keys). You can
skip keys entirely and use the built-in offline mock providers.

## API keys (all optional, all free-tier friendly)

Paste keys in the popup (Rocket icon → API keys) or onboarding. They are
stored only in your browser's local storage.

| Key | Used for | Free option |
| --- | --- | --- |
| OpenRouter | Chat, hints, plans, sparring, video analysis | Free models (default: `meta/muse-ember-1.1:free` with sequential fallback) |
| Deepgram | Streaming speech-to-text and text-to-speech | Free tier |
| ElevenLabs | Higher-quality TTS (optional alternative) | Free tier |
| Gemini | Vision: ink judging, notebook reading, character naming | Free tier |
| Supadata | YouTube transcripts | Free tier |

With no keys, Rocket runs in offline mock mode: chat, hints, diagrams, and
Dungeon Mode all work with canned local responses.

## Features

- **Page understanding** — Rocket reads the current page (headings, text,
  interactive elements, forms, errors, video) and can explain, summarize,
  or act on it with validated, confirmation-gated actions.
- **Proactive hints** — detects struggle signals (repeated clicks, failed
  actions, hesitation) and offers help at escalating levels, pausing when
  you're idle.
- **Voice** — streaming speech recognition with barge-in (say "stop" to
  interrupt), echo suppression, and typed fallback. Audio runs in an
  offscreen document; the mic never touches web pages.
- **Video watch-along** — transcript fetching, chapter picking, and
  understanding notes for YouTube lessons.
- **Tablet & notebook** — open a board window (Excalidraw or Rocket's own
  notebook page); Rocket watches your ink, judges pauses/stalls, and reads
  handwriting.
- **Character maker** — turn a photo into a custom pixel character.
- **Parent view** — diagnostics, concept mastery, misconceptions, dungeons
  and plans at a glance.
- **Dungeon Mode (New Tab)** — forge a dungeon from goals, battle through
  nodes with active-recall sparring, unlock prerequisites, and revisit weak
  concepts on a spaced schedule.

## Data & privacy

Everything is stored locally in your browser (IndexedDB + extension
storage). Page summaries, screenshots, audio, and handwriting are sent to
the AI providers you configure — that's the point of the tool — but nothing
is sent anywhere else, and keys never leave the extension. Use
**Export memory** in the popup to download a JSON backup (learner graph,
dungeons, plans, settings, custom character) and **Import** to restore it
on another device.

## Development

```powershell
npm run typecheck   # strict TypeScript over shared + extension
npm test            # vitest: sketch layout, provider coordinator, graph host
npm run build       # production build into extension/dist
npm run dev         # watch build with sourcemaps
```

Layout:

- `shared/src/` — contracts (types, Zod schemas), provider interfaces,
  diagram layout (`sketch.ts`), logger with secret redaction.
- `extension/src/background/` — service worker: provider coordinator,
  session manager, learner graph + dungeons, screenshots, trusted input
  (CDP), tablet watcher, handoff manager.
- `extension/src/content/` — page understanding, action executor/policy,
  agent loop, proactive engine, voice controller, companion UI.
- `extension/src/components/` — shadow-DOM companion panel, sprite pet,
  and the auto-sizing board.
- `extension/src/newtab/` — Dungeon Mode. `popup/`, `onboarding/`,
  `parent/`, `become/`, `notebook/` — the remaining pages.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Alt+Shift+P | Toggle companion panel |
| Alt+Shift+V | Toggle voice |
| Alt+Shift+D | Open Dungeon Mode (new tab) |
| Alt+Shift+T | Open tablet board |

## Documentation

Full developer documentation lives in [`docs/`](./docs/):

- [00-START-HERE.md](./docs/00-START-HERE.md) — handoff guide for any agent/developer picking up the project
- [01-ARCHITECTURE.md](./docs/01-ARCHITECTURE.md) — system design, contexts, message catalog, build pipeline
- [02-FEATURES.md](./docs/02-FEATURES.md) — every feature, page by page
- [03-DECISIONS.md](./docs/03-DECISIONS.md) — why the stack is what it is (and what was rejected)
- [04-DATA-MODEL.md](./docs/04-DATA-MODEL.md) — types, storage keys, learner graph, dungeons, export format
- [05-PROVIDERS.md](./docs/05-PROVIDERS.md) — provider contracts and the rate-limit coordinator policy
- [06-DEVELOPMENT.md](./docs/06-DEVELOPMENT.md) — setup, build/test, debugging, known gaps
- [07-CHANGELOG.md](./docs/07-CHANGELOG.md) — milestone history

## License

MIT
