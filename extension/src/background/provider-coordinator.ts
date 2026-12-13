import type {
  AgentInput, AgentDecision, InterventionInput, InterventionDecision, DiagramPlan,
  Plan, PlanStep, VideoChapter, LearnerState, PageSummary, ProviderConfig, ProviderMetrics,
} from "@shared/types";
import type { LLMProvider, STTProvider, TTSProvider, VisionProvider, TranscriptProvider, StorageProvider } from "@shared/providers";
import { MockLLMProvider, MockSTTProvider, MockTTSProvider, MockVisionProvider, MockTranscriptProvider } from "./providers/mock";
import { IndexedDBStorage } from "./storage/indexed-db";
import { log } from "@shared/logger";

const logger = log("provider-coordinator");

interface QueuedRequest<T> {
  id: string;
  type: string;
  payload: unknown;
  priority: number;
  resolve: (v: T) => void;
  reject: (e: Error) => void;
  timestamp: number;
  retries: number;
  dedupeKey?: string;
  executor: () => Promise<T>;
}

interface CachedResponse<T> { data: T; timestamp: number; expiresAt: number; hits: number }

export class ProviderCoordinator {
  private llm: LLMProvider = new MockLLMProvider();
  private stt: STTProvider = new MockSTTProvider();
  private tts: TTSProvider = new MockTTSProvider();
  private vision: VisionProvider = new MockVisionProvider();
  private transcript: TranscriptProvider = new MockTranscriptProvider();
  readonly storage: StorageProvider = new IndexedDBStorage();

  private config: ProviderConfig | null = null;
  private queue: QueuedRequest<unknown>[] = [];
  private active = 0;
  private cache = new Map<string, CachedResponse<unknown>>();
  private metrics: ProviderMetrics = {
    totalRequests: 0, successfulRequests: 0, failedRequests: 0,
    rateLimitedRequests: 0, totalLatencyMs: 0, totalTokens: 0,
  };
  private rateLimitUntil = 0;
  private readonly maxConcurrent = 3;
  private readonly defaultTimeout = 30000;
  private readonly cacheTTL = 5 * 60 * 1000;
  private queueTimer: ReturnType<typeof setInterval> | null = null;
  private cacheTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.queueTimer = setInterval(() => this.processQueue(), 100);
    this.cacheTimer = setInterval(() => this.cleanupCache(), 60000);
  }

  async initialize(config: ProviderConfig): Promise<void> {
    this.config = config;
    if (config.llm.apiKey && config.llm.provider === "openai") {
      const { OpenAILLMProvider } = await import("./providers/openai-llm");
      this.llm = new OpenAILLMProvider(config.llm);
    }
    if (config.stt.apiKey) {
      const { DeepgramSTTProvider } = await import("./providers/deepgram-stt");
      this.stt = new DeepgramSTTProvider();
    }
    if (config.tts.apiKey) {
      if (config.tts.provider === "elevenlabs") {
        const { ElevenLabsTTSProvider } = await import("./providers/elevenlabs-tts");
        this.tts = new ElevenLabsTTSProvider();
      } else {
        const { DeepgramTTSProvider } = await import("./providers/deepgram-tts");
        this.tts = new DeepgramTTSProvider();
      }
    }
    if (config.vision.apiKey) {
      const { GeminiVisionProvider } = await import("./providers/gemini-vision");
      this.vision = new GeminiVisionProvider();
    }
    if (config.transcript.apiKey) {
      const { SupadataTranscriptProvider } = await import("./providers/supadata-transcript");
      this.transcript = new SupadataTranscriptProvider();
    }
    logger.info("Providers initialized", {
      llm: this.llm.name, stt: this.stt.name, tts: this.tts.name,
      vision: this.vision.name, transcript: this.transcript.name,
    });
  }

  getLLM(): LLMProvider { return this.llm; }
  getSTT(): STTProvider { return this.stt; }
  getTTS(): TTSProvider { return this.tts; }
  getVision(): VisionProvider { return this.vision; }
  getTranscriptProvider(): TranscriptProvider { return this.transcript; }
  getMetrics(): ProviderMetrics { return { ...this.metrics }; }

  async decide(input: AgentInput): Promise<AgentDecision> {
    return this.enqueue("llm.decide", input, () => this.llm.decide(input));
  }
  async intervene(input: InterventionInput): Promise<InterventionDecision> {
    return this.enqueue("llm.intervene", input, () => this.llm.intervene(input));
  }
  async continueDiagram(input: AgentInput, current: DiagramPlan): Promise<DiagramPlan> {
    return this.enqueue("llm.continueDiagram", { input, current }, () => this.llm.continueDiagram(input, current));
  }
  async plan(input: { topic?: string; key?: string; page: PageSummary; learner: LearnerState }): Promise<Plan> {
    return this.enqueue("llm.plan", input, () => this.llm.plan(input));
  }
  async judge(input: { working: string; plan: Plan; learner: LearnerState }): Promise<PlanStep[]> {
    return this.enqueue("llm.judge", input, () => this.llm.judge(input));
  }
  async extractConcepts(input: { url: string; title: string; text: string; elements: PageSummary["elements"] }): Promise<string[]> {
    return this.enqueue("llm.extract", input, () => this.llm.extractConcepts(input));
  }
  async pickVideoChapter(input: { request: string; chapters: VideoChapter[] }): Promise<number> {
    return this.enqueue("llm.pickChapter", input, () => this.llm.pickVideoChapter(input));
  }
  async analyzeVideo(input: { url: string; title: string; transcript?: string; frames?: string[] }): Promise<{ understanding: string; notes: string[] }> {
    return this.enqueue("llm.analyzeVideo", input, () => this.llm.analyzeVideo(input));
  }
  async judgeInk(input: { frame: string; taskImage?: string; taskTitle?: string; taskUrl?: string; previousLines: string[]; reason: string; seq: number }) {
    return this.enqueue("vision.judgeInk", input, () => this.vision.judgeInk(input));
  }
  async readNotebook(input: { frame: string; previousLines: string[] }) {
    return this.enqueue("vision.readNotebook", input, () => this.vision.readNotebook(input));
  }
  async nameCharacterRegions(input: { numberedImage: string; regions: Array<{ id: number; size: number }>; photo?: string; hint?: string }) {
    return this.enqueue("vision.nameRegions", input, () => this.vision.nameCharacterRegions(input));
  }
  async getTranscript(videoUrl: string) {
    const cacheKey = `transcript:${videoUrl}`;
    const cached = this.getCached(cacheKey);
    if (cached) return cached as { transcript: string; chapters: VideoChapter[] } | null;
    const result = await this.enqueue("transcript.get", { videoUrl }, () => this.transcript.getTranscript(videoUrl));
    if (result) this.setCache(cacheKey, result);
    return result;
  }

  private enqueue<T>(type: string, payload: unknown, executor: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const dedupeKey = this.generateKey(type, payload);
      const existing = this.queue.find((r) => r.dedupeKey === dedupeKey);
      if (existing) {
        const origResolve = existing.resolve as (v: unknown) => void;
        const origReject = existing.reject;
        existing.resolve = ((v: unknown) => { origResolve(v); resolve(v as T); }) as (v: unknown) => void;
        existing.reject = (e: Error) => { origReject(e); reject(e); };
        return;
      }
      const req: QueuedRequest<unknown> = {
        id: crypto.randomUUID(),
        type,
        payload,
        priority: this.getPriority(type),
        resolve: resolve as (v: unknown) => void,
        reject,
        timestamp: Date.now(),
        retries: 0,
        dedupeKey,
        executor: executor as () => Promise<unknown>,
      };
      this.queue.push(req);
      this.queue.sort((a, b) => b.priority - a.priority);
      this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.active >= this.maxConcurrent) return;
    if (this.queue.length === 0) return;
    if (Date.now() < this.rateLimitUntil) return;

    const req = this.queue.shift();
    if (!req) return;

    this.active++;
    this.metrics.totalRequests++;
    const start = Date.now();

    try {
      const cacheKey = this.generateKey(req.type, req.payload);
      const cached = this.getCached(cacheKey);
      if (cached !== null && cached !== undefined) {
        req.resolve(cached);
        this.metrics.successfulRequests++;
        return;
      }

      const timeoutMs = this.config?.llm.timeoutMs ?? this.defaultTimeout;
      const result = await Promise.race([
        req.executor(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Request timeout")), timeoutMs)
        ),
      ]);

      this.setCache(cacheKey, result);
      req.resolve(result);
      this.metrics.successfulRequests++;
      this.metrics.totalLatencyMs += Date.now() - start;
    } catch (error) {
      this.metrics.failedRequests++;
      this.metrics.lastError = error instanceof Error ? error.message : String(error);
      this.metrics.lastErrorAt = Date.now();

      if (this.isRateLimitError(error)) {
        this.metrics.rateLimitedRequests++;
        this.rateLimitUntil = Date.now() + 60000;
        if (req.retries < 2) {
          req.retries++;
          req.timestamp = Date.now() + Math.min(1000 * 2 ** req.retries, 10000);
          this.queue.unshift(req);
          return;
        }
      }
      req.reject(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.active--;
      this.processQueue();
    }
  }

  private generateKey(type: string, payload: unknown): string {
    try {
      return `${type}:${JSON.stringify(payload).slice(0, 500)}`;
    } catch {
      return `${type}:${String(payload).slice(0, 500)}`;
    }
  }

  private getCached(key: string): unknown | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    entry.hits++;
    return entry.data;
  }

  private setCache(key: string, data: unknown): void {
    this.cache.set(key, { data, timestamp: Date.now(), expiresAt: Date.now() + this.cacheTTL, hits: 0 });
  }

  private cleanupCache(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) this.cache.delete(key);
    }
  }

  private getPriority(type: string): number {
    if (type.includes("decide") || type.includes("intervene")) return 10;
    if (type.includes("tts") || type.includes("stt")) return 8;
    if (type.includes("vision")) return 6;
    if (type.includes("transcript")) return 4;
    return 5;
  }

  private isRateLimitError(error: unknown): boolean {
    if (error instanceof Error) {
      const m = error.message.toLowerCase();
      return m.includes("rate limit") || m.includes("429") || m.includes("quota") || m.includes("too many");
    }
    return false;
  }

  shutdown(): void {
    if (this.queueTimer) clearInterval(this.queueTimer);
    if (this.cacheTimer) clearInterval(this.cacheTimer);
  }
}
