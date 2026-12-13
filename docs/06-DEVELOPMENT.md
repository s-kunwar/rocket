# Rocket Development Guide

## Prerequisites

- Node.js 18+ (this machine: Node v24.11.0, npm 11.6.1).
- Chrome (desktop) for loading the unpacked extension.
- Git for commits/pushes.
- Windows + PowerShell 5.1 in this environment: use `;` chaining and
  `if ($?) { ... }`, never `&&`/`||`/`??` in shell commands. Each shell
  call is a fresh process — always `Set-Location` to the rocket dir first,
  and use backslash paths.

## Setup (once)

```powershell
Set-Location "C:\Users\suraj\OneDrive\Desktop\bunnny\rocket"
npm install
```

Dependencies (root `package.json`): runtime `react`, `react-dom`, `zod`;
dev `esbuild`, `typescript`, `vitest`, `@types/chrome`, `@types/react`,
`@types/react-dom`. There is intentionally **no** LLM SDK, no server
framework, and no state library.

## Daily commands

| Command | What it does |
|---------|--------------|
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` — strict + `noUncheckedIndexedAccess` over `shared/` + `extension/src/` + `tests/`. Must be clean. |
| `npm test` | `vitest run` — suites in `tests/` (see below). Must pass. |
| `npm run build` | Production build → `extension/dist/` (minified). |
| `npm run dev` | Watch build with sourcemaps (`node extension/build.mjs --watch`). |

Always run all three gates (typecheck, test, build) before committing.

## Loading in Chrome

1. `npm run build`
2. `chrome://extensions` → enable **Developer mode** → **Load unpacked** →
   select `C:\Users\suraj\OneDrive\Desktop\bunnny\rocket\extension\dist`.
3. After any rebuild: click **Reload** on the Rocket card, then refresh
   open webpages (content scripts don't re-inject into already-open pages).
4. First install auto-opens onboarding. Keys are optional (mock mode).

## Debugging

- **Page console (F12 on any site):** content-script logs appear here.
  Init failures print `[Rocket] Content script init failed`. The shared
  logger prefixes messages by scope (`[controller]`, `[page-understanding]`…).
- **Service worker console:** `chrome://extensions` → Rocket → "service
  worker" (Inspect views) — background/coordinator/provider logs.
- **Offscreen document:** not directly inspectable; its errors surface as
  `voice.error` port messages → status text in the panel.
- **Dead UI checklist:** (1) Did you reload the extension *and* refresh the
  page? (2) Is the page `chrome://`/`chrome-extension://` (content scripts
  don't run there by design)? (3) Check `#rocket-companion-host` exists in
  the DOM. (4) Check the service worker console for init errors.
- **Manifest load errors:** Chrome is strict — max 4 commands, no `blob:`
  in CSP. Both bit us; see [03-DECISIONS.md](./03-DECISIONS.md) D8.

## Tests (`tests/`)

Vitest (node environment). `vitest.config.ts` aliases `@shared` →
`shared/src` (same as esbuild/tsconfig paths).

| File | Covers |
|------|--------|
| `tests/sketch.test.ts` | `layoutDiagram` depth-by-x layering, viewport fitting, empty plan, 36-node cap; `describeDiagramPlan`; `parseDiagramPlanChunk` (object input + existingIds dedupe); `mergeDiagramPlans` dedupe. |
| `tests/coordinator.test.ts` | Dedupe of identical concurrent `decide` calls, 5-min cache hits, independent payloads, metrics copy semantics. Mocks IndexedDB storage. |
| `tests/graph-host.test.ts` | Dungeon generation (linear prerequisites, boss last, staggered review dates), export/import round-trip. Mocks IndexedDB storage. |

Testing gotchas learned the hard way:

- `IndexedDBStorage`'s constructor opens IndexedDB immediately — in Node
  tests you **must** `vi.mock` the storage module before importing
  `ProviderCoordinator`/`GraphHost`, or you get unhandled
  `indexedDB is not defined` rejections.
- Write tests against the *real* APIs: `AgentInput.utterance` (not
  `userMessage`), `DiagramNode.type` (not `kind`), no `depth` field on
  laid-out nodes, `generateDungeonFromGoals(goals: string[])`,
  `exportAll`/`importAll`.
- Add tests only for behavior your change introduces/fixes; a few focused
  cases that fail without the change beat broad coverage chasing.

## TypeScript notes

- `strict` + `noUncheckedIndexedAccess`: array indexing yields
  `T | undefined`. Use `??` defaults / `?.` / non-null `!` only where an
  invariant genuinely holds (documented at call sites).
- Path alias `@shared/*` → `shared/src/*` in tsconfig, esbuild, and vitest.
  Keep all three in sync if you ever move it.
- The PCM worklet (`offscreen/pcm-worklet.ts`) declares its own
  `AudioWorkletProcessor`/`registerProcessor` globals — it's a separate
  realm; don't import app code into it.

## Build notes (`extension/build.mjs`)

- Entries: `background`, `content`, `offscreen`, `pcm-worklet`,
  `onboarding`, `popup`, `newtab`, `parent`, `become`, `notebook`.
- Copies `manifest.json`, `public/` tree, and HTML shells into `dist/`.
  The notebook shell lives at `extension/notebook.html` (repo root of the
  extension folder) and is copied via a `../notebook.html` entry — if you
  add a page, add both its entry and its HTML copy line.
- `dist/` is gitignored. Never commit build output.

## Git workflow

- Remote: `origin` → `https://github.com/s-kunwar/rocket.git`, branch `main`.
- Commit per major change, push immediately. Message format: short subject,
  body explaining *why*, trailer
  `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`.
- PowerShell quirk: `git push` writes progress to stderr, which PowerShell
  surfaces as a `NativeCommandError` and a nonzero `$?` even on success.
  Verify with `git --no-pager log --oneline -1` / `git status` instead of
  trusting the exit code.
- History so far is in [07-CHANGELOG.md](./07-CHANGELOG.md).

## Known gaps / unverified areas (as of v0.1)

1. **No live-browser verification by the agent.** The extension loads and
   mounts (user-confirmed), but a full feature walkthrough in Chrome
   (voice with a real Deepgram key, tablet ink judging with a real Gemini
   key, video watch-along) still needs a human pass.
2. **SpritePet strip dimensions:** the generated rabbit manifest assumes
   128×128 single frames (`frames: 1`). If any Bunny sprite PNG is actually
   a multi-frame strip, that state will render cropped/wrong — eyeball each
   state once in Chrome and fix `manifest.json`/`SpritePet` math if needed.
3. **Learner context in content script:** `CompanionController.getLearner()`
   returns an empty learner stub — the real graph isn't wired into agent
   input yet. Wire via a `graph.get` round-trip (cached) when touching this.
4. **Export conversation history** is always `[]` — sessions aren't
   aggregated into exports yet.
5. **Dungeon sparring score parsing** is regex/heuristic over free-form LLM
   replies — may misfire; consider a structured score field if it does.
6. **Demo pages** (`demo-pages/`) are static fixtures copied from Bunny;
   nothing serves them now that there's no server — open via `file://` or
   any static server for testing.
7. **1 npm audit vulnerability** (high) noted at install time; not yet
   triaged. Run `npm audit` before any release.
8. **Free-tier quotas still exhaust.** The coordinator dedupes/caches/
   backs off, but sustained heavy use across many tabs will still hit
   provider limits. That's inherent to $0 APIs.

## Troubleshooting quick reference

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| "Too many shortcuts" on load | >4 commands in manifest | Keep ≤4 (D8) |
| CSP `blob:` load error | `worker-src ... blob:` | Use `worker-src 'self'` (D8) |
| No pet on page | Stale content script / wrong page type | Reload extension + refresh page; not on `chrome://` pages |
| Pet visible, chat dead | Background SW asleep/erroring | Check SW console; send `health` message |
| Voice does nothing | No Deepgram key / mic denied / offscreen failed | Check onboarding mic step; SW console for offscreen errors |
| 429s everywhere | Free quota exhausted | Wait for reset; coordinator backoff is 60s; reduce tabs |
| Typecheck noise on indexing | `noUncheckedIndexedAccess` | `??`/`?.` fixes; don't relax the flag (D11) |
