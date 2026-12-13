# Rocket — Start Here (for any agent picking up development)

This folder is the complete handoff documentation for the Rocket Chrome
extension. Read this file first, then follow the reading order below. Every
doc is written so a fresh agent with zero prior context can work safely.

## What Rocket is

Rocket is a Chrome MV3 learning-companion extension: a from-scratch redesign
of the earlier "Bunny" extension, keeping the same features and characters
but with a simpler, faster, server-free stack. It lives in a webpage as a
sprite pet (Bunny), understands the page, chats/hints/acts with validated
actions, supports streaming voice, watches video lessons, watches your
handwriting on a tablet/notebook board, and turns the New Tab page into
"Dungeon Mode" — a retro progression map where spaced-repetition sparring
battles revisit what you've learned.

**Hard constraints (do not violate):**

1. **The original Bunny repo at `C:\Users\suraj\OneDrive\Desktop\bunnny\Bunny`
   must never be modified.** It is read-only reference material. All work
   happens in `C:\Users\suraj\OneDrive\Desktop\bunnny\rocket\`.
2. **No local server.** Everything runs inside the extension. Do not
   reintroduce a Node server, a port, or a `localhost` dependency.
3. **Free APIs only.** The user runs on free tiers. Every provider call must
   go through the `ProviderCoordinator` (concurrency cap, dedupe, cache,
   backoff). Never fan out parallel calls to the same provider.
4. **Keys stay in the browser.** API keys live in `chrome.storage.local`
   under `rocket.providerConfig`. Never commit keys, never log them (the
   shared logger redacts secrets — keep it that way).
5. **Commit after each major change** to
   `https://github.com/s-kunwar/rocket.git` (branch `main`), with the
   `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`
   trailer.

## Reading order

| # | Doc | What it covers |
|---|-----|----------------|
| 1 | [01-ARCHITECTURE.md](./01-ARCHITECTURE.md) | System design, processes, message flow, build pipeline |
| 2 | [02-FEATURES.md](./02-FEATURES.md) | Every user-facing feature, page by page |
| 3 | [03-DECISIONS.md](./03-DECISIONS.md) | Why the stack is what it is; alternatives rejected; trade-offs |
| 4 | [04-DATA-MODEL.md](./04-DATA-MODEL.md) | Types, storage keys, learner graph, dungeons, export format |
| 5 | [05-PROVIDERS.md](./05-PROVIDERS.md) | LLM/STT/TTS/vision/transcript providers + coordinator policy |
| 6 | [06-DEVELOPMENT.md](./06-DEVELOPMENT.md) | Setup, build, test, load-in-Chrome, debugging, known gaps |
| 7 | [07-CHANGELOG.md](./07-CHANGELOG.md) | Commit history and what each milestone changed |

## Repo map (top level)

```
rocket/
  package.json          deps + scripts (dev/build/typecheck/test)
  tsconfig.json         strict TS, noUncheckedIndexedAccess, @shared paths
  vitest.config.ts      test alias for @shared
  .env.example          documents that keys now live in extension storage
  README.md             user-facing install/feature doc
  docs/                 this documentation set
  shared/src/           contracts shared by all extension contexts
    types.ts            every interface/type (single source of truth)
    schemas.ts          Zod schemas + action policy helpers
    providers.ts        provider interfaces (LLM/STT/TTS/Vision/Transcript/Storage)
    sketch.ts           diagram auto-layout (the board sizing intelligence)
    logger.ts           scoped logger with secret redaction
  extension/
    manifest.json       MV3 manifest (permissions, commands, CSP, newtab)
    build.mjs           esbuild bundling → extension/dist
    notebook.html       shell for the notebook page (copied by build)
    public/             static assets copied verbatim to dist
      characters/rabbit/  29 sprite states + manifest.json (128px frames)
      ui/, scene/, icons/, fonts/, burrow.css
    src/
      background/       service worker (see 01-ARCHITECTURE)
      content/          content script entry + CompanionController
      components/       CompanionRoot UI, Board canvas, SpritePet
      page-understanding/  DOM extraction → PageSummary
      actions/          policy, executor (30 actions), overlay highlight
      agent/            bounded agent loop
      proactive/        struggle-signal tracker + hint engine
      voice/            content-side voice state machine
      offscreen/        mic capture + TTS playback document + PCM worklet
      settings/         SettingsManager (settings + secrets storage)
      popup/ onboarding/ newtab/ parent/ become/ notebook/   pages
  tests/                vitest suites (sketch, coordinator, graph-host)
  demo-pages/           static demo sites copied from Bunny (test fixtures)
```

## Current status (as of last commit)

- Typecheck clean, production build clean, 16 vitest tests passing.
- Extension loads in Chrome (after two manifest fixes: max 4 commands,
  CSP `blob:` removal) and the companion UI mounts (after the render-first
  mount fix).
- **Not yet verified in a live browser session by the agent** (no browser in
  the agent environment): full feature walkthrough, voice with a real
  Deepgram key, tablet ink judging with a real Gemini key, sprite strip
  dimensions against the generated manifest. See "Known gaps" in
  [06-DEVELOPMENT.md](./06-DEVELOPMENT.md).
- Git: `main` pushed to `origin` (github.com/s-kunwar/rocket). Latest
  commits are listed in [07-CHANGELOG.md](./07-CHANGELOG.md).

## How to make a change (checklist)

1. Read the relevant doc(s) above before touching code.
2. Make the smallest complete change; don't refactor unrelated code.
3. Run `npm run typecheck`, `npm test`, `npm run build` — all must pass.
4. If you changed behavior, update the matching doc in `docs/` and add a
   line to [07-CHANGELOG.md](./07-CHANGELOG.md).
5. Commit with a clear message + Co-authored-by trailer; push to `origin main`.
6. Tell the user to reload the unpacked extension in Chrome to test.

## Environment notes (Windows)

- Use backslash paths in shell commands; PowerShell 5.1 (no `&&`/`||`/`??`
  chaining — use `;` and `if ($?) { ... }`).
- Each shell call is a fresh process: `Set-Location` and env vars do not
  persist between calls. Always `Set-Location` to the rocket dir first.
- Node v24, npm 11, git 2.51 on this machine.
