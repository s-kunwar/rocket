import type { LLMProvider } from "@shared/providers";
import type { AgentInput, AgentDecision, InterventionInput, InterventionDecision, DiagramPlan, Plan, PlanStep, LLMProviderConfig, VideoChapter, LearnerState, PageSummary } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("openai-llm");

const SYSTEM_PROMPT = `You are Bunny, a friendly learning companion for kids. You help students regain momentum without doing their work for them.
Rules:
- Never reveal the final answer on assessments. Give hints that guide thinking.
- Keep spoken replies short (1-3 sentences) unless asked for a longer explanation.
- Use the page summary to point at relevant elements by their id.
- For diagram requests, return a structured diagramPlan with nodes and connections. Size the diagram to the task: small tasks get small diagrams, large flows get more nodes and a larger viewport.
- Always return valid JSON matching the schema.`;

export class OpenAILLMProvider implements LLMProvider {
  readonly name: string;
  readonly models: string[];
  private config: LLMProviderConfig;

  constructor(config: LLMProviderConfig) {
    this.config = config;
    this.name = `openai:${config.model}`;
    this.models = [config.model, ...config.fallbackModels];
  }

  private async chat(messages: Array<{ role: string; content: unknown }>, maxTokens: number, model?: string): Promise<string> {
    const useModel = model || this.config.model;
    const baseUrl = (this.config.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs || 15000);

    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({
          model: useModel,
          messages,
          max_tokens: maxTokens,
          temperature: 0.3,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`LLM ${res.status}: ${text.slice(0, 300)}`);
      }

      const data = await res.json();
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("Empty LLM response");
      return content;
    } finally {
      clearTimeout(timer);
    }
  }

  private async chatWithFallback(messages: Array<{ role: string; content: unknown }>, maxTokens: number): Promise<string> {
    let lastError: unknown = new Error("No models configured");
    for (const model of this.models) {
      try {
        return await this.chat(messages, maxTokens, model);
      } catch (e) {
        lastError = e;
        logger.warn("Model attempt failed", { model, error: e instanceof Error ? e.message : String(e) });
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.includes("429") || msg.toLowerCase().includes("rate limit")) {
          logger.warn("Rate limited, trying next model", { model });
          continue;
        }
      }
    }
    throw lastError;
  }

  async decide(input: AgentInput): Promise<AgentDecision> {
    const context = this.formatContext(input);
    const messages = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: context },
    ];
    const raw = await this.chatWithFallback(messages, this.config.maxTokens || 2400);
    const parsed = JSON.parse(raw);
    return parsed as AgentDecision;
  }

  async intervene(input: InterventionInput): Promise<InterventionDecision> {
    const messages = [
      { role: "system", content: "You decide whether a struggling student should be offered help. Be conservative: only intervene at bubble/speech level. Return JSON: {shouldIntervene, level, offer, reason}." },
      { role: "user", content: `Page: ${input.page.title}\nSignals: ${JSON.stringify(input.signals)}\nErrors: ${input.page.errors.join("; ")}` },
    ];
    const raw = await this.chatWithFallback(messages, 400);
    return JSON.parse(raw) as InterventionDecision;
  }

  async continueDiagram(input: AgentInput, current: DiagramPlan): Promise<DiagramPlan> {
    const messages = [
      { role: "system", content: "Continue the diagram. Return JSON DiagramPlan with additional nodes/connections, do not repeat existing nodes. Set complete=true when done." },
      { role: "user", content: `Request: ${input.utterance}\nCurrent diagram: ${JSON.stringify(current)}` },
    ];
    const raw = await this.chatWithFallback(messages, 1600);
    const chunk = JSON.parse(raw) as DiagramPlan;
    const existingIds = new Set(current.nodes.map((n) => n.id));
    const merged: DiagramPlan = {
      nodes: [...current.nodes, ...chunk.nodes.filter((n) => !existingIds.has(n.id))],
      connections: [...current.connections, ...chunk.connections],
      complete: chunk.complete,
      viewport: chunk.viewport || current.viewport,
    };
    return merged;
  }

  async plan(input: { topic?: string; key?: string; page: PageSummary; learner: LearnerState }): Promise<Plan> {
    const title = input.topic || input.key || input.page.title || "Learning plan";
    const messages = [
      { role: "system", content: "Create a learning plan as JSON: {key,title,source,planner,steps:[{id,title,description,type,status}],createdAt,updatedAt,eventHistory}. 3-6 steps." },
      { role: "user", content: `Topic: ${title}\nPage: ${input.page.title}\nLearner concepts: ${input.learner.concepts.map((c) => c.name).join(", ")}` },
    ];
    const raw = await this.chatWithFallback(messages, 1200);
    const parsed = JSON.parse(raw);
    return {
      key: parsed.key || title.toLowerCase().replace(/\s+/g, "-"),
      title: parsed.title || title,
      source: parsed.source || "learner",
      planner: "remote",
      steps: parsed.steps || [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      eventHistory: [],
    };
  }

  async judge(input: { working: string; plan: Plan; learner: LearnerState }): Promise<PlanStep[]> {
    const messages = [
      { role: "system", content: "Judge student working against plan steps. Return JSON array of updated steps with status done/current/todo." },
      { role: "user", content: `Plan: ${JSON.stringify(input.plan.steps)}\nWorking:\n${input.working}` },
    ];
    const raw = await this.chatWithFallback(messages, 800);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : input.plan.steps;
  }

  async extractConcepts(input: { url: string; title: string; text: string; elements: PageSummary["elements"] }): Promise<string[]> {
    const messages = [
      { role: "system", content: "Extract key learning concepts from the text. Return JSON array of strings, max 8." },
      { role: "user", content: `Title: ${input.title}\nURL: ${input.url}\nText: ${input.text.slice(0, 3000)}` },
    ];
    const raw = await this.chatWithFallback(messages, 400);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  }

  async pickVideoChapter(input: { request: string; chapters: VideoChapter[] }): Promise<number> {
    const messages = [
      { role: "system", content: "Pick the chapter index most relevant to the request. Return JSON number." },
      { role: "user", content: `Request: ${input.request}\nChapters:\n${input.chapters.map((c, i) => `${i}: ${c.title} @ ${c.stamp}`).join("\n")}` },
    ];
    const raw = await this.chatWithFallback(messages, 100);
    const n = parseInt(raw.replace(/\D/g, ""), 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(n, input.chapters.length - 1)) : 0;
  }

  async analyzeVideo(input: { url: string; title: string; transcript?: string; frames?: string[] }): Promise<{ understanding: string; notes: string[] }> {
    const messages = [
      { role: "system", content: "Analyze the video transcript. Return JSON {understanding, notes[]} with timestamped private notes." },
      { role: "user", content: `Title: ${input.title}\nURL: ${input.url}\nTranscript: ${(input.transcript || "").slice(0, 6000)}` },
    ];
    const raw = await this.chatWithFallback(messages, 1200);
    const parsed = JSON.parse(raw);
    return { understanding: parsed.understanding || "", notes: parsed.notes || [] };
  }

  private formatContext(input: AgentInput): string {
    const parts: string[] = [];
    parts.push(`STUDENT: ${input.utterance}`);
    if (input.goal && input.goal !== input.utterance) parts.push(`GOAL: ${input.goal}`);
    if (input.conversation.length) {
      parts.push("RECENT CONVERSATION:");
      for (const t of input.conversation.slice(-8)) parts.push(`${t.role}: ${t.text.slice(0, 300)}`);
    }
    parts.push(`\nPAGE: ${input.page.title} (${input.page.url})`);
    if (input.page.headings.length) parts.push(`Headings: ${input.page.headings.join(" | ")}`);
    parts.push(`Text: ${input.page.text.slice(0, 2500)}`);
    if (input.page.elements.length) {
      parts.push("\nELEMENTS (use ids to target):");
      for (const el of input.page.elements.slice(0, 60)) {
        parts.push(`- ${el.id} <${el.tag}${el.role ? ` role=${el.role}` : ""}> "${el.name || el.text || ""}"${el.sensitive ? " [sensitive]" : ""}${el.states.disabled ? " [disabled]" : ""}`);
      }
    }
    if (input.page.errors.length) parts.push(`\nErrors: ${input.page.errors.join("; ")}`);
    if (input.page.successes.length) parts.push(`Successes: ${input.page.successes.join("; ")}`);
    if (input.signals.level !== "quiet") parts.push(`\nStruggle signals: level=${input.signals.level}, incorrect=${input.signals.incorrectAttempts}, time=${Math.round(input.signals.timeOnProblem / 1000)}s`);
    if (input.learner.concepts.length) {
      parts.push(`\nLearner knows: ${input.learner.concepts.slice(0, 10).map((c) => `${c.name} (${Math.round(c.mastery * 100)}%)`).join(", ")}`);
    }
    if (input.video?.understanding) parts.push(`\nVIDEO NOTES: ${input.video.understanding.slice(0, 2000)}`);
    if (input.video?.heard) parts.push(`\nJUST HEARD IN VIDEO: ${input.video.heard.slice(0, 800)}`);
    parts.push(`\nReturn JSON AgentDecision: {action, done, reason, say?, taskType?}. Action types: observe, speak, explain, ask_user, ask_confirmation, finish, highlight, point_to, click, double_click, right_click, hover, drag, focus, type, clear, select, press_enter, press_key, scroll, scroll_to, navigate, open_tab, switch_tab, go_back, wait, look_up, make_plan, show_plan, sketch, video.`);
    return parts.join("\n");
  }
}
