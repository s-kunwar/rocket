# Rocket Data Model

Single source of truth for types: `shared/src/types.ts`. This doc explains
the shapes, where they live, and how they evolve. If this doc and the code
disagree, the code wins — fix this doc in the same commit.

## Storage locations

| Store | Key(s) | Contents | Owner |
|-------|--------|----------|-------|
| `chrome.storage.local` | `rocket.settings` | `UserSettings` | SettingsManager |
| `chrome.storage.local` | `rocket.providerConfig` | `StoredProviderSecrets` (API keys) | SettingsManager |
| `chrome.storage.session` | `rocket.sessions` | Per-tab sessions (record keyed by tabId) | SessionManager |
| IndexedDB `rocket-db` / store `keyval` | `rocket.learnerGraph` | `LearnerState` | GraphHost |
| IndexedDB | `rocket.dungeons` | `Record<dungeonId, DungeonMap>` | GraphHost |
| IndexedDB | `rocket.plans` | `Record<planKey, Plan>` | GraphHost |
| IndexedDB | `rocket.customCharacter` | `CustomCharacter` | GraphHost / become page |

Notes:

- IndexedDB writes from GraphHost are debounced (500ms) — mutations are
  in-memory first, flushed by `scheduleWrite`/`flushWrites`.
- Sessions live in `chrome.storage.session` so they vanish when the browser
  closes but survive page navigations within a tab.
- Nothing is stored server-side; there is no server.

## Core types (`shared/src/types.ts`)

### PageSummary (what the agent sees)

```ts
interface PageSummary {
  url: string; title: string;
  headings: string[]; text: string;            // text ≤ 120k chars
  elements: ElementInfo[];                      // ≤ 120, stable registry ids
  forms: ...; dialogs: ...; errors: string[]; successes: string[];
  selection?: string;                           // ≤ 500 chars
  viewport: Rect; scroll: Point;
  isQuiz: boolean; isPdf: boolean;
  video: { ... } | null;
  timestamp: number;
}
```

`ElementInfo` carries a stable id (`el-N` from the page-understanding
registry), tag/role/label, rect, and state flags (disabled, checked,
expanded, sensitive…). The agent references elements by id; the executor
resolves ids back to live DOM nodes via the registry.

### AgentInput / AgentDecision / AgentAction

```ts
interface AgentInput {
  utterance: string; goal: string;
  conversation: ConversationTurn[];
  page: PageSummary;
  recentActions: ActionResult[];
  signals: StruggleSignals;
  learner: LearnerState;
  lastElementId?: string;
  screenshot?: string;                          // data URL, optional
  tablet?: TabletContext; video?: VideoContext;
  demoMode?: boolean;
}
```

`AgentDecision` = `{ action: AgentAction, reply?: string, ... }` validated
against Zod schemas in `shared/src/schemas.ts` before execution.
`AgentAction` is a discriminated union of 30 variants (see
[02-FEATURES.md](./02-FEATURES.md) §4). Policy helpers in `schemas.ts`:
`requiresConfirmation(action)`, `isForbidden(action)`.

### ConversationTurn

`{ role: "user" | "assistant", text: string, timestamp: number }`.
Sessions cap history at 40 turns.

### StruggleSignals

```ts
interface StruggleSignals {
  repeatedClicks; disabledControlHits; failedActions; validationErrors;
  incorrectAttempts; timeOnProblem; urlOscillation; deadEnds; hesitationMs;
  level: "quiet" | "question" | "bubble" | "speech";
}
```

Produced by `SignalTracker.computeSignals(page)` in the proactive engine.

### LearnerState (the long-term memory)

```ts
interface LearnerState {
  id: string;
  concepts: ConceptState[];
  misconceptions: Misconception[];
  diagnostics: Diagnostics;
  createdAt: number; updatedAt: number;
}
```

- `ConceptState`: `{ id, label, attempts, correct, struggles, mastery (0–1),
  lastExposure, spacedRepetitionDue }`.
- `Misconception`: recorded wrong beliefs with the concept they attach to.
- `Diagnostics`: session/hint/step counters, accuracy-style aggregates,
  interests, fading concepts, review needs, help acceptance, independence.

`defaultLearner()` (in `session-manager.ts`) creates a fresh graph.
`nextReview(mastery, now)` (in `graph-host.ts`) returns
`now + {1|3|7|21} days` for mastery `<0.3 | <0.6 | <0.8 | ≥0.8`.

### Plan / PlanStep / PlanEvent

- `Plan`: `{ key, topic?, steps: PlanStep[], eventHistory: PlanEvent[],
  createdAt, updatedAt }`.
- `PlanStep`: `{ id, title, status: "pending"|"active"|"done"|"failed",
  evidence?, completedAt? }`.
- `PlanEvent`: `{ type: "step_completed"|"step_failed"|"hint"|...,
  stepId, timestamp, details? }` — `details.conceptId` links events to
  concepts; `details.evidence` is stored on the completed step.

GraphHost applies events: `step_completed` → concept attempts+1, correct+1,
mastery +0.1 (cap 1), review rescheduled; `step_failed` → attempts+1,
struggles+1, mastery −0.05 (floor 0), review sooner; matching plan steps
are marked done with evidence and the event appended to history.

### DungeonMap / DungeonNode

```ts
interface DungeonMap {
  id: string; name: string; theme: string;
  nodes: DungeonNode[]; connections: { from, to, type: "path" }[];
  currentNodeId?: string;
  createdAt: number; updatedAt: number;
}

interface DungeonNode {
  id: string; conceptId: string; title: string; description: string;
  type: "challenge" | "review" | "boss";       // NOTE: field is `type`, not `kind`
  difficulty: number;                            // 1–3
  prerequisites: string[];                       // node ids
  status: "available" | "locked" | "completed" | "mastered";
  attempts: number; bestScore: number;          // bestScore 0–100
  masteryThreshold: number;                      // 0.8
  spacedRepetitionDue: number;                   // epoch ms
  x: number; y: number;                          // map grid position
  lastAttempt?: number;
}
```

`generateDungeonFromGoals(goals: string[])` (single array argument):
node *i* prerequisites node *i−1*; first node `available`, rest `locked`;
last node is `boss`; `type` cycles `challenge` (i%3==0) / `review`;
`spacedRepetitionDue = now + i days`; positions on a 4-column grid
(`x = 80 + (i%4)*220`, `y = 80 + floor(i/4)*180`).

### DiagramPlan / DiagramNode / DiagramConnection

```ts
interface DiagramPlan {
  nodes: DiagramNode[]; connections: DiagramConnection[];
  complete: boolean; viewport?: Rect;
}
interface DiagramNode {
  id: string; label: string;
  type: "concept" | "step" | "example" | "question" | "answer" | "branch";
  x: number; y: number; width?: number; height?: number;
}
interface DiagramConnection {
  from: string; to: string; label?: string;
  type: "prerequisite" | "leads_to" | "example_of" | "branch" | "contrast";
}
```

Layout constants (`shared/src/sketch.ts`): `NODE_W=180`, `NODE_H=64`,
`GAP_X=60`, `GAP_Y=50`, `MAX_NODES=36`. Depth = longest path from a root;
x = `40 + depth*(NODE_W+GAP_X)`; viewport = content bounds + 40px padding.
There is **no `depth` field on laid-out nodes** — depth is encoded in x.

### Settings & secrets

`UserSettings` (non-secret): `proactiveHelp`, `videoCompanion`
(`"ask"|...`), `spokenReplies`, `debugPanel`, `trustedInput`,
`reducedMotion` (`"system"|"on"|"off"`), `character`, `voiceEnabled`,
`voiceProvider` (`"deepgram"|"elevenlabs"`), `language`.
Defaults in `extension/src/settings/index.ts` (`DEFAULT_SETTINGS`).

`StoredProviderSecrets`: `llmApiKey`, `llmBaseUrl`
(default `https://openrouter.ai/api/v1`), `llmModel` (default
`meta/muse-ember-1.1:free`), `llmFallbackModels` (default
`["nvidia/nemotron-3.5-super-vl:free"]`), `deepgramApiKey`,
`elevenLabsApiKey`, `elevenLabsVoiceId`, `geminiApiKey`, `supadataApiKey`.

`SettingsManager.getProviderConfig()` maps secrets → `ProviderConfig`
(see [05-PROVIDERS.md](./05-PROVIDERS.md)).

### ExportData (v1)

```ts
interface ExportData {
  version: 1; exportedAt: number;
  learner: LearnerState;
  dungeons: DungeonMap[]; plans: Plan[];
  conversationHistory: [];            // currently always empty (known gap)
  settings: UserSettings;
  customCharacter?: CustomCharacter;
}
```

`GraphHost.exportAll(settings?)` / `importAll(data)` (note names — not
`exportData`/`importData`). Import validates `version === 1` and rewrites
all IndexedDB keys atomically-ish via `Promise.all`.

### CharacterManifest

```ts
interface CharacterManifest {
  name: string; frameWidth: number; frameHeight: number;
  states: Array<{ name, frames, frameDuration, loop, transitions: string[] }>;
}
```

The shipped rabbit manifest: 29 states, `frames: 1` each, 128×128.
**The file must not have a UTF-8 BOM** (see Decisions D7).

## ProviderConfig / ProviderMetrics

See [05-PROVIDERS.md](./05-PROVIDERS.md).

## Session shape (per tab)

Stored in `chrome.storage.session` under `rocket.sessions` as a record by
tabId: `{ tabId, conversation: ConversationTurn[] (≤40), panelOpen,
pendingLoop?: { goal, stepsTaken, maxSteps }, lastActiveAt, ... }`.
`SessionManager` also tracks the active tab and pauses proactive engines
on browser idle.
