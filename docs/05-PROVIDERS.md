# Rocket Providers & Rate-Limit Policy

All external API traffic goes through `ProviderCoordinator`
(`extension/src/background/provider-coordinator.ts`). Content scripts and
pages never call providers directly. This doc is the contract: if you add a
provider call anywhere else, you're doing it wrong.

## Provider interfaces (`shared/src/providers.ts`)

```ts
interface LLMProvider {
  name: string;
  decide(input: AgentInput): Promise<AgentDecision>;
  intervene(input: InterventionInput): Promise<InterventionDecision>;
  continueDiagram(input: AgentInput, current: DiagramPlan): Promise<DiagramPlan>;
  plan(input: { topic?; key?; page: PageSummary; learner: LearnerState }): Promise<Plan>;
  judge(input: { working: string; plan: Plan; learner: LearnerState }): Promise<PlanStep[]>;
  extractConcepts(input: { url; title; text; elements }): Promise<string[]>;
  pickVideoChapter(input: { request: string; chapters: VideoChapter[] }): Promise<number>;
  analyzeVideo(input: { url; title; transcript?; frames? }): Promise<{ understanding; notes[] }>;
}
interface STTProvider { name; start(...); stop(); ... }        // streaming
interface TTSProvider { name; speak(text, callbacks); ... }    // streaming PCM
interface VisionProvider {
  judgeInk(input): Promise<InkJudgement>;
  readNotebook(input): Promise<NotebookReading>;
  nameCharacterRegions(input): Promise<...>;
}
interface TranscriptProvider { getTranscript(url): Promise<{ transcript; chapters } | null> }
interface StorageProvider { get/set/delete/clear/keys }        // IndexedDB impl
```

## Coordinator policy (the rate-limit core)

`ProviderCoordinator` holds one instance of each provider (real or mock,
chosen at `initialize(config)`), plus:

- **Queue + concurrency cap:** `maxConcurrent = 3`. A 100ms interval timer
  drains the queue; `processQueue` also runs after every enqueue/completion.
- **Priority:** queue sorted by priority desc — `decide`/`intervene` 10,
  `tts`/`stt` 8, `vision` 6, default 5, `transcript` 4. Interactive chat
  always jumps ahead of background vision/transcript work.
- **Dedupe:** key = `` `${type}:${JSON.stringify(payload).slice(0,500)}` ``.
  A second identical in-flight request attaches its resolve/reject to the
  first — one network call, both callers answered.
- **Cache:** successful results cached under the same key for 5 minutes
  (`cacheTTL`), checked before execution. Transcripts additionally cached
  by URL in `getTranscript`.
- **Timeout:** `Promise.race` against `config.llm.timeoutMs` (default
  15000ms for LLM from settings; coordinator default 30000ms).
- **429 handling:** errors whose message contains `rate limit`, `429`,
  `quota`, or `too many` set `rateLimitUntil = now + 60s` (the whole queue
  pauses), increment `rateLimitedRequests`, and re-queue the request with
  backoff `min(1000 * 2^retries, 10000)`ms — max 2 retries, then reject.
- **Metrics:** `getMetrics()` returns a copy of
  `{ totalRequests, successfulRequests, failedRequests, rateLimitedRequests,
  totalLatencyMs, totalTokens, lastError?, lastErrorAt? }`. Exposed via the
  background `health` message.
- **Shutdown:** `shutdown()` clears the queue/cache interval timers (used
  by tests).

Public API used by the background router: `decide`, `intervene`,
`continueDiagram`, `plan`, `judge`, `extractConcepts`, `pickVideoChapter`,
`analyzeVideo`, `judgeInk`, `readNotebook`, `nameCharacterRegions`,
`getTranscript`, getters `getLLM/getSTT/getTTS/getVision/getTranscriptProvider`
(note: `getTranscriptProvider`, because `getTranscript` is the fetch method),
`getMetrics`, `initialize`, `shutdown`, and the public `storage` field.

## Provider selection (`initialize`)

Called at background startup and again whenever secrets change
(`settings.updateSecrets` re-initializes). Rules:

- LLM: real `OpenAILLMProvider` only if `config.llm.apiKey` **and**
  `config.llm.provider === "openai"`; otherwise `MockLLMProvider`.
- STT: `DeepgramSTTProvider` if a Deepgram key exists, else mock.
- TTS: ElevenLabs if `tts.provider === "elevenlabs"` and key present;
  Deepgram if key present; else mock (browser `speechSynthesis`).
- Vision: `GeminiVisionProvider` if Gemini key present, else mock.
- Transcript: `SupadataTranscriptProvider` if key present, else mock.

Real providers are loaded via dynamic `import()` so mock-only installs
don't pay their bundle cost in the hot path (they're still bundled).

## LLM provider (`providers/openai-llm.ts`)

- Plain `fetch` against an OpenAI-compatible base URL — **no SDK**.
- Defaults (from `SettingsManager.getProviderConfig`): base
  `https://openrouter.ai/api/v1`, model `meta/muse-ember-1.1:free`,
  fallback `nvidia/nemotron-3.5-super-vl:free`, `effort: "minimal"` for
  muse-ember else `"low"`, `maxTokens: 2400`, `timeoutMs: 15000`,
  `maxRetries: 0` (retries are the coordinator's job).
- **Sequential fallback only:** try primary model; on failure try each
  fallback in order. Never parallel — parallel racing triples quota burn.
- System prompt + context formatter build the prompt from `AgentInput`
  (page summary, learner, signals, conversation). Responses are parsed and
  validated against the Zod schemas in `shared/src/schemas.ts`; invalid
  output is treated as a provider error (coordinator may retry/backoff).
- 429-aware: quota/rate-limit responses throw errors containing `429` /
  `quota` so the coordinator's backoff engages.

## STT (`providers/deepgram-stt.ts`) and offscreen capture

The background STT provider exists for interface completeness; the live
voice path runs in the offscreen document (`extension/src/offscreen/index.ts`):

- `getUserMedia` → 16kHz `AudioContext` → AudioWorklet `pcm-processor`
  (`pcm-worklet.ts`, declares `AudioWorkletProcessor`/`registerProcessor`
  globals) → Float32 frames → Int16 → Deepgram Flux v2 WebSocket
  (`wss://api.deepgram.com/v2/listen?model=flux-general-en&encoding=linear16&sample_rate=16000&channels=1&interim_results=true&eot_threshold=0.4&eot_timeout=3000`,
  auth via `["token", apiKey]` subprotocol).
- Results/EndOfTurn events → port messages `voice.transcript`
  (`{ text, isFinal }`); per-frame RMS → `voice.level`; errors →
  `voice.error`.

## TTS (`providers/deepgram-tts.ts`, `providers/elevenlabs-tts.ts`, offscreen)

Live playback also runs in the offscreen document:

- ElevenLabs (if `voiceProvider === "elevenlabs"` + key + voice id):
  `POST https://api.elevenlabs.io/v1/text-to-speech/{voiceId}/stream?output_format=pcm_24000`,
  model `eleven_flash_v2_5`, streamed PCM16 → Float32 → buffered (≥2
  chunks) → 24kHz `AudioBuffer` playback.
- Deepgram speak v1 WebSocket (`model=flux-rufus-en`, `linear16`, 24000Hz):
  send `{type:"Speak", text}` + `{type:"Flush"}`; binary PCM frames played
  the same way.
- Fallback: browser `speechSynthesis` (in offscreen, and again in the
  content-side `VoiceController` if the message round-trip fails).
- `tts.interrupt` stops the current source and closes sockets (barge-in).

## Vision (`providers/gemini-vision.ts`)

Gemini `generateContent` calls for:

- `judgeInk({ frame, taskImage?, taskTitle?, taskUrl?, previousLines,
  reason: "pause"|"stall", seq })` → `InkJudgement` (`solved`, feedback).
- `readNotebook({ frame, previousLines })` → `NotebookReading` (transcribed
  lines).
- `nameCharacterRegions({ numberedImage, regions, photo?, hint? })` →
  region names for the character maker.

Any failure falls back to the mock vision provider's canned judgement so
the tablet loop never hard-fails. Default model from settings:
`gemini-3.8-flash` (configurable via secrets plumbing).

## Transcripts (`providers/supadata-transcript.ts`)

`getTranscript(videoUrl)` → `{ transcript, chapters: VideoChapter[] } | null`
via Supadata. Coordinator caches by URL; null results are not cached.

## Mock providers (`providers/mock.ts`)

Full interface implementations with canned local responses:

- `MockLLMProvider.decide` — keyword-routed: hint/help/stuck → hint reply;
  diagram/sketch/draw → a small valid `DiagramPlan`; click/find → a
  `highlight` action; otherwise a generic chat reply. **Note:** it reads
  `input.utterance` (not `userMessage`) — tests must use the real
  `AgentInput` shape.
- `MockSTTProvider`, `MockTTSProvider` (browser speech), `MockVisionProvider`,
  `MockTranscriptProvider` — minimal no-network implementations.

Mocks are the default whenever a key is missing, which is what makes the
zero-config demo work.

## Adding a new provider call — checklist

1. Add/extend the interface in `shared/src/providers.ts` + types in
   `shared/src/types.ts`.
2. Implement in a `providers/*.ts` file; add a mock in `mock.ts`.
3. Expose through `ProviderCoordinator` (enqueue with a type string so
   priority/dedupe/cache apply). **Never call a provider directly from a
   message handler.**
4. Wire selection in `coordinator.initialize` + config mapping in
   `SettingsManager.getProviderConfig` + secret field + popup form field.
5. Add the background message type and route it.
6. Add/extend tests (coordinator dedupe/cache behavior is the pattern).
