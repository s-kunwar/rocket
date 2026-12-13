import { z } from "zod";

export const PointSchema = z.object({ x: z.number(), y: z.number() });
export const RectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

export const ElementStateSchema = z.object({
  disabled: z.boolean().optional(), checked: z.boolean().optional(), selected: z.boolean().optional(),
  expanded: z.boolean().optional(), required: z.boolean().optional(), invalid: z.boolean().optional(),
  placeholder: z.string().optional(), value: z.string().optional(), readonly: z.boolean().optional(),
});

export const ElementInfoSchema = z.object({
  id: z.string(), tag: z.string(), role: z.string().optional(), name: z.string().optional(),
  text: z.string().optional(), rect: RectSchema, states: ElementStateSchema,
  sensitive: z.boolean(), frameId: z.number().optional(),
});

export const PageSummarySchema = z.object({
  url: z.string(), title: z.string(), headings: z.array(z.string()), text: z.string(),
  elements: z.array(ElementInfoSchema),
  forms: z.array(z.object({ id: z.string(), action: z.string().optional(), method: z.string().optional(), fields: z.array(ElementInfoSchema) })),
  dialogs: z.array(z.object({ id: z.string(), role: z.enum(["alert", "dialog", "alertdialog"]), title: z.string().optional(), text: z.string(), buttons: z.array(ElementInfoSchema) })),
  errors: z.array(z.string()), successes: z.array(z.string()), selection: z.string(),
  viewport: RectSchema, scroll: PointSchema, isQuiz: z.boolean(), isPdf: z.boolean(),
  video: z.object({
    elementId: z.string(), src: z.string().optional(), title: z.string().optional(),
    duration: z.number(), currentTime: z.number(), playbackRate: z.number(), paused: z.boolean(),
    hasCaptions: z.boolean(),
    captionTracks: z.array(z.object({ label: z.string(), language: z.string(), kind: z.enum(["subtitles", "captions"]), src: z.string().optional() })),
  }).optional(),
  timestamp: z.number(),
});

export const ConversationTurnSchema = z.object({
  role: z.enum(["user", "assistant", "system"]), text: z.string(), timestamp: z.number(),
  action: z.unknown().optional(), result: z.unknown().optional(),
});

export const StruggleSignalsSchema = z.object({
  repeatedClicks: z.number(), disabledControlHits: z.number(), failedActions: z.number(),
  validationErrors: z.number(), incorrectAttempts: z.number(), timeOnProblem: z.number(),
  urlOscillation: z.number(), deadEnds: z.number(), hesitationMs: z.number(),
  level: z.enum(["quiet", "question", "bubble", "speech"]),
});

export const AgentInputSchema = z.object({
  utterance: z.string(), goal: z.string(), conversation: z.array(ConversationTurnSchema),
  page: PageSummarySchema, recentActions: z.array(z.unknown()), signals: StruggleSignalsSchema,
  learner: z.unknown(), lastElementId: z.string().optional(), screenshot: z.string().optional(),
  tablet: z.unknown().optional(), video: z.unknown().optional(), demoMode: z.boolean().optional(),
});

export const InterventionInputSchema = z.object({
  page: PageSummarySchema, signals: StruggleSignalsSchema, learner: z.unknown(),
  conversation: z.array(ConversationTurnSchema), demoMode: z.boolean().optional(),
});

const Base = { reason: z.string() };

export const AgentActionSchema = z.discriminatedUnion("action", [
  z.object({ ...Base, action: z.literal("observe") }),
  z.object({ ...Base, action: z.literal("speak"), say: z.string(), taskType: z.enum(["chat", "hint", "explanation", "encouragement", "celebration"]) }),
  z.object({ ...Base, action: z.literal("explain"), say: z.string() }),
  z.object({ ...Base, action: z.literal("ask_user"), question: z.string() }),
  z.object({ ...Base, action: z.literal("ask_confirmation"), question: z.string() }),
  z.object({ ...Base, action: z.literal("finish"), say: z.string() }),
  z.object({ ...Base, action: z.literal("highlight"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("point_to"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("click"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("double_click"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("right_click"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("hover"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("drag"), fromElementId: z.string(), toElementId: z.string() }),
  z.object({ ...Base, action: z.literal("focus"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("type"), elementId: z.string(), text: z.string() }),
  z.object({ ...Base, action: z.literal("clear"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("select"), elementId: z.string(), value: z.string() }),
  z.object({ ...Base, action: z.literal("press_enter"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("press_key"), elementId: z.string(), key: z.string() }),
  z.object({ ...Base, action: z.literal("scroll"), direction: z.enum(["up", "down", "left", "right"]), amount: z.number().optional() }),
  z.object({ ...Base, action: z.literal("scroll_to"), elementId: z.string() }),
  z.object({ ...Base, action: z.literal("navigate"), url: z.string() }),
  z.object({ ...Base, action: z.literal("open_tab"), url: z.string() }),
  z.object({ ...Base, action: z.literal("switch_tab"), tabId: z.number() }),
  z.object({ ...Base, action: z.literal("go_back") }),
  z.object({ ...Base, action: z.literal("wait"), ms: z.number().min(0).max(30000) }),
  z.object({ ...Base, action: z.literal("look_up"), query: z.string(), prefer: z.string().optional() }),
  z.object({ ...Base, action: z.literal("make_plan"), topic: z.string().optional(), key: z.string().optional() }),
  z.object({ ...Base, action: z.literal("show_plan"), key: z.string() }),
  z.object({ ...Base, action: z.literal("sketch"), diagramPlan: z.unknown() }),
  z.object({ ...Base, action: z.literal("video"), videoAction: z.object({ type: z.enum(["play", "pause", "seek", "rate", "chapter"]), timestamp: z.number().optional(), offset: z.number().optional(), rate: z.number().optional(), chapterIndex: z.number().optional() }) }),
]);

export const AgentDecisionSchema = z.object({
  action: AgentActionSchema, done: z.boolean(), reason: z.string(), say: z.string().optional(),
  taskType: z.enum(["chat", "hint", "explanation", "encouragement", "celebration"]).optional(),
});

export const InterventionDecisionSchema = z.object({
  shouldIntervene: z.boolean(), level: z.enum(["quiet", "question", "bubble", "speech"]),
  offer: z.string().optional(), reason: z.string(),
});

export const DiagramNodeSchema = z.object({
  id: z.string(), label: z.string(),
  type: z.enum(["concept", "step", "example", "question", "answer", "branch"]),
  x: z.number(), y: z.number(), width: z.number().optional(), height: z.number().optional(),
  style: z.object({ fill: z.string().optional(), stroke: z.string().optional(), strokeWidth: z.number().optional(), radius: z.number().optional(), fontSize: z.number().optional(), fontWeight: z.string().optional() }).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const DiagramConnectionSchema = z.object({
  from: z.string(), to: z.string(), label: z.string().optional(),
  type: z.enum(["prerequisite", "leads_to", "example_of", "branch", "contrast"]),
  style: z.object({ stroke: z.string().optional(), strokeWidth: z.number().optional(), dashArray: z.array(z.number()).optional(), arrowHead: z.boolean().optional() }).optional(),
});

export const DiagramPlanSchema = z.object({
  nodes: z.array(DiagramNodeSchema), connections: z.array(DiagramConnectionSchema),
  complete: z.boolean(), viewport: RectSchema.optional(),
});

export const PlanStepSchema = z.object({
  id: z.string(), title: z.string(), description: z.string(),
  type: z.enum(["problem", "topic", "resource", "practice", "review"]),
  status: z.enum(["todo", "current", "done", "blocked"]),
  resource: z.object({
    id: z.string(), title: z.string(), url: z.string(),
    type: z.enum(["video", "article", "interactive", "pdf", "exercise"]),
    duration: z.number().optional(), source: z.string(), concepts: z.array(z.string()),
  }).optional(),
  evidence: z.string().optional(), completedAt: z.number().optional(),
});

export const PlanSchema = z.object({
  key: z.string(), title: z.string(), source: z.enum(["learner", "page", "dungeon"]),
  planner: z.enum(["local", "remote"]), steps: z.array(PlanStepSchema),
  createdAt: z.number(), updatedAt: z.number(),
  eventHistory: z.array(z.object({
    type: z.enum(["step_started", "step_completed", "step_failed", "resource_opened", "hint_given", "misconception_detected"]),
    stepId: z.string(), timestamp: z.number(), details: z.record(z.unknown()).optional(),
  })),
});

export const DungeonNodeSchema = z.object({
  id: z.string(), conceptId: z.string(), title: z.string(), description: z.string(),
  type: z.enum(["review", "challenge", "boss", "bonus"]), difficulty: z.number(),
  prerequisites: z.array(z.string()), status: z.enum(["locked", "available", "current", "completed", "mastered"]),
  attempts: z.number(), bestScore: z.number(), lastAttempt: z.number().optional(),
  masteryThreshold: z.number(), spacedRepetitionDue: z.number().optional(), x: z.number(), y: z.number(),
});

export const DungeonMapSchema = z.object({
  id: z.string(), name: z.string(), theme: z.string(), nodes: z.array(DungeonNodeSchema),
  connections: z.array(z.object({ from: z.string(), to: z.string(), type: z.enum(["path", "branch", "shortcut"]) })),
  currentNodeId: z.string().optional(), createdAt: z.number(), updatedAt: z.number(),
});

export const SparringSessionSchema = z.object({
  id: z.string(), nodeId: z.string(), conceptId: z.string(), challenge: z.string(),
  expectedReasoning: z.array(z.string()),
  userResponses: z.array(z.object({ text: z.string(), timestamp: z.number(), evaluated: z.boolean(), score: z.number().optional(), feedback: z.string().optional() })),
  status: z.enum(["active", "won", "lost", "abandoned"]), startedAt: z.number(), endedAt: z.number().optional(),
});

export const UserSettingsSchema = z.object({
  proactiveHelp: z.boolean(), videoCompanion: z.enum(["ask", "on", "off"]), spokenReplies: z.boolean(),
  debugPanel: z.boolean(), trustedInput: z.boolean(), reducedMotion: z.enum(["system", "on", "off"]),
  character: z.enum(["default", "custom"]), voiceEnabled: z.boolean(),
  voiceProvider: z.enum(["deepgram", "elevenlabs"]), language: z.string(),
});

export const ExportDataSchema = z.object({
  version: z.number(), exportedAt: z.number(), learner: z.unknown(),
  dungeons: z.array(DungeonMapSchema), plans: z.array(PlanSchema),
  conversationHistory: z.array(ConversationTurnSchema), settings: UserSettingsSchema,
  customCharacter: z.unknown().optional(),
});

export type ValidatedAgentInput = z.infer<typeof AgentInputSchema>;
export type ValidatedAgentDecision = z.infer<typeof AgentDecisionSchema>;
export type ValidatedInterventionDecision = z.infer<typeof InterventionDecisionSchema>;
export type ValidatedDiagramPlan = z.infer<typeof DiagramPlanSchema>;
export type ValidatedPlan = z.infer<typeof PlanSchema>;
export type ValidatedDungeonMap = z.infer<typeof DungeonMapSchema>;
export type ValidatedExportData = z.infer<typeof ExportDataSchema>;

export const validateAgentInput = (v: unknown) => AgentInputSchema.parse(v);
export const validateAgentDecision = (v: unknown) => AgentDecisionSchema.parse(v);
export const validateInterventionDecision = (v: unknown) => InterventionDecisionSchema.parse(v);
export const validateDiagramPlan = (v: unknown) => DiagramPlanSchema.parse(v);
export const validatePlan = (v: unknown) => PlanSchema.parse(v);
export const validateDungeonMap = (v: unknown) => DungeonMapSchema.parse(v);
export const validateExportData = (v: unknown) => ExportDataSchema.parse(v);

export function requiresConfirmation(action: { action: string }): boolean {
  return ["navigate", "open_tab", "type", "click", "press_enter", "select", "drag", "double_click", "right_click"].includes(action.action);
}

export function isForbidden(action: { action: string; text?: string }, element?: { sensitive?: boolean }): boolean {
  if (element?.sensitive) return true;
  if (action.action === "type" && action.text) {
    if (/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/.test(action.text)) return true;
    if (/^(password|passcode|pin|otp|code|secret)$/i.test(action.text.trim())) return true;
  }
  return false;
}
