import type {
  AgentInput, AgentDecision, InterventionInput, InterventionDecision, DiagramPlan,
  Plan, PlanStep, VideoChapter, LearnerState, PageSummary, InkJudgement, NotebookReading,
} from "./types";

export interface LLMProvider {
  readonly name: string;
  readonly models: string[];
  decide(input: AgentInput, onPartial?: (partial: string) => void): Promise<AgentDecision>;
  intervene(input: InterventionInput): Promise<InterventionDecision>;
  continueDiagram(input: AgentInput, current: DiagramPlan): Promise<DiagramPlan>;
  plan(input: { topic?: string; key?: string; page: PageSummary; learner: LearnerState }): Promise<Plan>;
  judge(input: { working: string; plan: Plan; learner: LearnerState }): Promise<PlanStep[]>;
  extractConcepts(input: { url: string; title: string; text: string; elements: PageSummary["elements"] }): Promise<string[]>;
  pickVideoChapter(input: { request: string; chapters: VideoChapter[] }): Promise<number>;
  analyzeVideo(input: { url: string; title: string; transcript?: string; frames?: string[] }): Promise<{ understanding: string; notes: string[] }>;
}

export interface STTTranscript { text: string; isFinal: boolean; confidence: number; startTime: number; endTime: number; speaker?: number }
export interface STTSession {
  sendAudio(pcm: Float32Array): void;
  onTranscript(cb: (t: STTTranscript) => void): void;
  onError(cb: (e: Error) => void): void;
  close(): void;
}
export interface STTProvider {
  readonly name: string;
  connect(config: { apiKey: string; model: string; eagerEotThreshold: number }): Promise<STTSession>;
}

export interface TTSConfig { voiceId?: string; modelId?: string; speed: number; pitch: number; expressivity: number }
export interface TTSStream {
  onAudio(cb: (pcm: Float32Array) => void): void;
  onEnd(cb: () => void): void;
  onError(cb: (e: Error) => void): void;
  interrupt(): void;
  close(): void;
}
export interface TTSProvider {
  readonly name: string;
  speak(text: string, config: TTSConfig): Promise<TTSStream>;
}

export interface VisionProvider {
  readonly name: string;
  judgeInk(input: { frame: string; taskImage?: string; taskTitle?: string; taskUrl?: string; previousLines: string[]; reason: string; seq: number }): Promise<InkJudgement>;
  readNotebook(input: { frame: string; previousLines: string[] }): Promise<NotebookReading>;
  nameCharacterRegions(input: { numberedImage: string; regions: Array<{ id: number; size: number }>; photo?: string; hint?: string }): Promise<Record<number, { name: string; color: string }>>;
}

export interface TranscriptProvider {
  readonly name: string;
  getTranscript(videoUrl: string): Promise<{ transcript: string; chapters: VideoChapter[] } | null>;
}

export interface StorageProvider {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
  keys(): Promise<string[]>;
}
