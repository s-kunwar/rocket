export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }

export type ElementState = {
  disabled?: boolean; checked?: boolean; selected?: boolean; expanded?: boolean;
  required?: boolean; invalid?: boolean; placeholder?: string; value?: string; readonly?: boolean;
};

export interface ElementInfo {
  id: string; tag: string; role?: string; name?: string; text?: string;
  rect: Rect; states: ElementState; sensitive: boolean; frameId?: number;
}

export interface CaptionTrack { label: string; language: string; kind: "subtitles" | "captions"; src?: string }
export interface VideoInfo {
  elementId: string; src?: string; title?: string; duration: number; currentTime: number;
  playbackRate: number; paused: boolean; hasCaptions: boolean; captionTracks: CaptionTrack[];
}
export interface FormInfo { id: string; action?: string; method?: string; fields: ElementInfo[] }
export interface DialogInfo { id: string; role: "alert" | "dialog" | "alertdialog"; title?: string; text: string; buttons: ElementInfo[] }

export interface PageSummary {
  url: string; title: string; headings: string[]; text: string; elements: ElementInfo[];
  forms: FormInfo[]; dialogs: DialogInfo[]; errors: string[]; successes: string[];
  selection: string; viewport: Rect; scroll: Point; isQuiz: boolean; isPdf: boolean;
  video?: VideoInfo; timestamp: number;
}

export interface ConversationTurn {
  role: "user" | "assistant" | "system"; text: string; timestamp: number;
  action?: AgentAction; result?: ActionResult;
}

export interface ConceptState {
  id: string; name: string; aliases: string[]; mastery: number; exposures: number;
  dwellTime: number; questions: number; attempts: number; correct: number; hints: number;
  struggles: number; selfCorrections: number; lastExposure: number; sources: string[];
  prerequisites: string[]; related: string[]; spacedRepetitionDue?: number;
}

export interface Misconception {
  id: string; conceptId: string; belief: string; evidence: string[];
  status: "active" | "resolved" | "recurring"; resolvedAt?: number; resolvedHow?: string;
}

export interface Diagnostics {
  accuracy: number; precision: number; recallAfterTime: number; retention: number;
  curiosity: number; interests: string[]; fadingConcepts: string[]; reviewNeeds: string[];
  helpAcceptance: number; independence: number; resourceEfficacy: Record<string, number>;
}

export interface LearnerState {
  concepts: ConceptState[]; misconceptions: Misconception[]; diagnostics: Diagnostics; lastUpdated: number;
}

export interface StruggleSignals {
  repeatedClicks: number; disabledControlHits: number; failedActions: number;
  validationErrors: number; incorrectAttempts: number; timeOnProblem: number;
  urlOscillation: number; deadEnds: number; hesitationMs: number;
  level: "quiet" | "question" | "bubble" | "speech";
}

export interface VideoChapter { title: string; stamp: string; t: number }

export interface TabletContext { boardFrame?: string; laptop?: string; taskTitle?: string; taskUrl?: string }
export interface VideoContext { understanding?: string; heard?: string; chapters?: VideoChapter[] }

export interface AgentInput {
  utterance: string; goal: string; conversation: ConversationTurn[]; page: PageSummary;
  recentActions: ActionResult[]; signals: StruggleSignals; learner: LearnerState;
  lastElementId?: string; screenshot?: string; tablet?: TabletContext; video?: VideoContext; demoMode?: boolean;
}

export interface InterventionInput {
  page: PageSummary; signals: StruggleSignals; learner: LearnerState;
  conversation: ConversationTurn[]; demoMode?: boolean;
}

export interface VideoAction {
  type: "play" | "pause" | "seek" | "rate" | "chapter";
  timestamp?: number; offset?: number; rate?: number; chapterIndex?: number;
}

export type AgentAction =
  | { action: "observe"; reason: string }
  | { action: "speak"; say: string; taskType: "chat" | "hint" | "explanation" | "encouragement" | "celebration"; reason: string }
  | { action: "explain"; say: string; reason: string }
  | { action: "ask_user"; question: string; reason: string }
  | { action: "ask_confirmation"; question: string; reason: string }
  | { action: "finish"; say: string; reason: string }
  | { action: "highlight"; elementId: string; reason: string }
  | { action: "point_to"; elementId: string; reason: string }
  | { action: "click"; elementId: string; reason: string }
  | { action: "double_click"; elementId: string; reason: string }
  | { action: "right_click"; elementId: string; reason: string }
  | { action: "hover"; elementId: string; reason: string }
  | { action: "drag"; fromElementId: string; toElementId: string; reason: string }
  | { action: "focus"; elementId: string; reason: string }
  | { action: "type"; elementId: string; text: string; reason: string }
  | { action: "clear"; elementId: string; reason: string }
  | { action: "select"; elementId: string; value: string; reason: string }
  | { action: "press_enter"; elementId: string; reason: string }
  | { action: "press_key"; elementId: string; key: string; reason: string }
  | { action: "scroll"; direction: "up" | "down" | "left" | "right"; amount?: number; reason: string }
  | { action: "scroll_to"; elementId: string; reason: string }
  | { action: "navigate"; url: string; reason: string }
  | { action: "open_tab"; url: string; reason: string }
  | { action: "switch_tab"; tabId: number; reason: string }
  | { action: "go_back"; reason: string }
  | { action: "wait"; ms: number; reason: string }
  | { action: "look_up"; query: string; prefer?: string; reason: string }
  | { action: "make_plan"; topic?: string; key?: string; reason: string }
  | { action: "show_plan"; key: string; reason: string }
  | { action: "sketch"; diagramPlan: DiagramPlan; reason: string }
  | { action: "video"; videoAction: VideoAction; reason: string };

export interface ActionResult {
  success: boolean; action: AgentAction; observation?: PageSummary;
  error?: string; newErrors?: string[]; newSuccesses?: string[]; urlChanged?: boolean; timestamp: number;
}

export interface AgentDecision {
  action: AgentAction; done: boolean; reason: string; say?: string;
  taskType?: "chat" | "hint" | "explanation" | "encouragement" | "celebration";
}

export interface InterventionDecision {
  shouldIntervene: boolean; level: "quiet" | "question" | "bubble" | "speech"; offer?: string; reason: string;
}

export interface NodeStyle { fill?: string; stroke?: string; strokeWidth?: number; radius?: number; fontSize?: number; fontWeight?: string }
export interface ConnectionStyle { stroke?: string; strokeWidth?: number; dashArray?: number[]; arrowHead?: boolean }

export interface DiagramNode {
  id: string; label: string; type: "concept" | "step" | "example" | "question" | "answer" | "branch";
  x: number; y: number; width?: number; height?: number; style?: NodeStyle; metadata?: Record<string, unknown>;
}
export interface DiagramConnection {
  from: string; to: string; label?: string;
  type: "prerequisite" | "leads_to" | "example_of" | "branch" | "contrast"; style?: ConnectionStyle;
}
export interface DiagramPlan { nodes: DiagramNode[]; connections: DiagramConnection[]; complete: boolean; viewport?: Rect }

export interface LearningResource {
  id: string; title: string; url: string; type: "video" | "article" | "interactive" | "pdf" | "exercise";
  duration?: number; source: string; concepts: string[];
}
export interface PlanStep {
  id: string; title: string; description: string; type: "problem" | "topic" | "resource" | "practice" | "review";
  status: "todo" | "current" | "done" | "blocked"; resource?: LearningResource; evidence?: string; completedAt?: number;
}
export interface PlanEvent {
  type: "step_started" | "step_completed" | "step_failed" | "resource_opened" | "hint_given" | "misconception_detected";
  stepId: string; timestamp: number; details?: Record<string, unknown>;
}
export interface Plan {
  key: string; title: string; source: "learner" | "page" | "dungeon"; planner: "local" | "remote";
  steps: PlanStep[]; createdAt: number; updatedAt: number; eventHistory: PlanEvent[];
}

export interface DungeonNode {
  id: string; conceptId: string; title: string; description: string;
  type: "review" | "challenge" | "boss" | "bonus"; difficulty: number; prerequisites: string[];
  status: "locked" | "available" | "current" | "completed" | "mastered";
  attempts: number; bestScore: number; lastAttempt?: number; masteryThreshold: number;
  spacedRepetitionDue?: number; x: number; y: number;
}
export interface DungeonConnection { from: string; to: string; type: "path" | "branch" | "shortcut" }
export interface DungeonMap {
  id: string; name: string; theme: string; nodes: DungeonNode[]; connections: DungeonConnection[];
  currentNodeId?: string; createdAt: number; updatedAt: number;
}

export interface SparringResponse { text: string; timestamp: number; evaluated: boolean; score?: number; feedback?: string }
export interface SparringSession {
  id: string; nodeId: string; conceptId: string; challenge: string; expectedReasoning: string[];
  userResponses: SparringResponse[]; status: "active" | "won" | "lost" | "abandoned";
  startedAt: number; endedAt?: number;
}

export interface UserSettings {
  proactiveHelp: boolean; videoCompanion: "ask" | "on" | "off"; spokenReplies: boolean;
  debugPanel: boolean; trustedInput: boolean; reducedMotion: "system" | "on" | "off";
  character: "default" | "custom"; voiceEnabled: boolean; voiceProvider: "deepgram" | "elevenlabs"; language: string;
}

export interface CharacterState { name: string; frames: number; frameDuration: number; loop: boolean; transitions: string[] }
export interface CharacterManifest { name: string; frameWidth: number; frameHeight: number; states: CharacterState[] }
export interface CustomCharacter { manifest: CharacterManifest; strips: Record<string, string>; createdAt: number }

export interface ExportData {
  version: number; exportedAt: number; learner: LearnerState; dungeons: DungeonMap[]; plans: Plan[];
  conversationHistory: ConversationTurn[]; settings: UserSettings; customCharacter?: CustomCharacter;
}

export interface LLMProviderConfig {
  provider: "openai" | "mock"; apiKey: string; baseUrl: string; model: string;
  fallbackModels: string[]; effort: "none" | "minimal" | "low" | "medium" | "high";
  maxTokens: number; timeoutMs: number; maxRetries: number;
}
export interface STTProviderConfig { provider: "deepgram"; apiKey: string; model: string; eagerEotThreshold: number; timeoutMs: number }
export interface TTSProviderConfig {
  provider: "deepgram" | "elevenlabs"; apiKey: string; voiceId?: string; modelId?: string;
  speed: number; pitch: number; expressivity: number; timeoutMs: number;
}
export interface VisionProviderConfig { provider: "gemini" | "mock"; apiKey: string; model: string; timeoutMs: number }
export interface TranscriptProviderConfig { provider: "supadata" | "none"; apiKey: string; timeoutMs: number }

export interface ProviderConfig {
  llm: LLMProviderConfig; stt: STTProviderConfig; tts: TTSProviderConfig;
  vision: VisionProviderConfig; transcript: TranscriptProviderConfig;
}

export interface ProviderMetrics {
  totalRequests: number; successfulRequests: number; failedRequests: number; rateLimitedRequests: number;
  totalLatencyMs: number; totalTokens: number; lastError?: string; lastErrorAt?: number;
}

export interface InkJudgement {
  lines: string[]; status: "correct" | "incorrect" | "partial" | "unclear"; confidence: number;
  wrongLineBoxes: Rect[]; exactMarkBoxes: Rect[]; solved: boolean; analogousNote?: string;
}
export interface NotebookReading { lines: string[]; paperBounds: Rect; lineBoxes: Rect[] }
