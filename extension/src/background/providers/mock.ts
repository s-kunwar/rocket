import type { LLMProvider, STTProvider, STTSession, TTSProvider, TTSStream, VisionProvider, TranscriptProvider } from "@shared/providers";
import type { AgentInput, AgentDecision, InterventionInput, InterventionDecision, DiagramPlan, Plan, PlanStep, InkJudgement, NotebookReading } from "@shared/types";

export class MockLLMProvider implements LLMProvider {
  readonly name = "mock";
  readonly models = ["mock"];

  async decide(input: AgentInput): Promise<AgentDecision> {
    const u = input.utterance.toLowerCase();
    const page = input.page;
    if (u.includes("hint") || u.includes("help") || u.includes("stuck")) {
      return { action: { action: "speak", say: "Let's break it into smaller steps. What do you know so far?", taskType: "hint", reason: "mock hint" }, done: true, reason: "mock", say: "Let's break it into smaller steps. What do you know so far?", taskType: "hint" };
    }
    if (u.includes("summarize") || u.includes("summary")) {
      const text = page.text.slice(0, 300);
      return { action: { action: "speak", say: `Here's the gist: ${text}`, taskType: "explanation", reason: "mock summary" }, done: true, reason: "mock", say: `Here's the gist: ${text}`, taskType: "explanation" };
    }
    if (u.includes("diagram") || u.includes("draw") || u.includes("flowchart") || u.includes("block diagram")) {
      const plan: DiagramPlan = {
        nodes: [
          { id: "n1", label: "Start", type: "step", x: 40, y: 40 },
          { id: "n2", label: "Process", type: "step", x: 40, y: 140 },
          { id: "n3", label: "End", type: "step", x: 40, y: 240 },
        ],
        connections: [
          { from: "n1", to: "n2", type: "leads_to" },
          { from: "n2", to: "n3", type: "leads_to" },
        ],
        complete: true,
      };
      return { action: { action: "sketch", diagramPlan: plan, reason: "mock diagram" }, done: true, reason: "mock", say: "Here's a simple diagram to get started." };
    }
    const first = page.elements[0];
    if (first && (u.includes("click") || u.includes("press") || u.includes("open"))) {
      return { action: { action: "click", elementId: first.id, reason: "mock click" }, done: false, reason: "mock" };
    }
    return { action: { action: "speak", say: `I see you're on "${page.title}". What would you like to do?`, taskType: "chat", reason: "mock chat" }, done: true, reason: "mock", say: `I see you're on "${page.title}". What would you like to do?`, taskType: "chat" };
  }

  async intervene(input: InterventionInput): Promise<InterventionDecision> {
    if (input.signals.level === "speech" || input.signals.level === "bubble") {
      return { shouldIntervene: true, level: input.signals.level, offer: "Want a hint?", reason: "mock intervention" };
    }
    return { shouldIntervene: false, level: "quiet", reason: "mock: no intervention" };
  }

  async continueDiagram(_input: AgentInput, current: DiagramPlan): Promise<DiagramPlan> {
    return { ...current, complete: true };
  }

  async plan(input: { topic?: string; key?: string }): Promise<Plan> {
    const title = input.topic || input.key || "Learning plan";
    return {
      key: input.key || title.toLowerCase().replace(/\s+/g, "-"),
      title,
      source: "learner",
      planner: "local",
      steps: [
        { id: "s1", title: "Understand the basics", description: `Learn the core ideas of ${title}`, type: "topic", status: "current" },
        { id: "s2", title: "Practice with examples", description: "Work through guided examples", type: "practice", status: "todo" },
        { id: "s3", title: "Try it yourself", description: "Solve problems independently", type: "practice", status: "todo" },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      eventHistory: [],
    };
  }

  async judge(input: { working: string; plan: Plan }): Promise<PlanStep[]> {
    return input.plan.steps.map((s) => ({ ...s, status: input.working.trim() ? ("done" as const) : s.status }));
  }

  async extractConcepts(input: { title: string; text: string }): Promise<string[]> {
    const words = input.text.toLowerCase().match(/\b[a-z]{4,}\b/g) || [];
    const freq = new Map<string, number>();
    for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
    return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w);
  }

  async pickVideoChapter(input: { request: string; chapters: Array<{ title: string; t: number }> }): Promise<number> {
    const q = input.request.toLowerCase();
    let best = 0, bestScore = -1;
    input.chapters.forEach((c, i) => {
      const score = c.title.toLowerCase().split(/\W+/).filter((w) => w && q.includes(w)).length;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    return best;
  }

  async analyzeVideo(input: { title: string; transcript?: string }): Promise<{ understanding: string; notes: string[] }> {
    const t = input.transcript || "";
    return {
      understanding: t ? `Video "${input.title}" covers: ${t.slice(0, 400)}` : `No transcript available for "${input.title}".`,
      notes: t ? [t.slice(0, 200)] : [],
    };
  }
}

export class MockSTTProvider implements STTProvider {
  readonly name = "mock-stt";
  async connect(): Promise<STTSession> {
    return {
      sendAudio() {},
      onTranscript() {},
      onError() {},
      close() {},
    };
  }
}

export class MockTTSProvider implements TTSProvider {
  readonly name = "mock-tts";
  async speak(text: string): Promise<TTSStream> {
    const utter = new SpeechSynthesisUtterance(text);
    speechSynthesis.speak(utter);
    return {
      onAudio() {},
      onEnd(cb) { utter.onend = cb; },
      onError(cb) { utter.onerror = () => cb(new Error("TTS error")); },
      interrupt() { speechSynthesis.cancel(); },
      close() { speechSynthesis.cancel(); },
    };
  }
}

export class MockVisionProvider implements VisionProvider {
  readonly name = "mock-vision";
  async judgeInk(input: { previousLines: string[] }): Promise<InkJudgement> {
    return {
      lines: input.previousLines,
      status: "unclear",
      confidence: 0,
      wrongLineBoxes: [],
      exactMarkBoxes: [],
      solved: false,
    };
  }
  async readNotebook(input: { previousLines: string[] }): Promise<NotebookReading> {
    return {
      lines: input.previousLines,
      paperBounds: { x: 0, y: 0, width: 800, height: 600 },
      lineBoxes: [],
    };
  }
  async nameCharacterRegions(): Promise<Record<number, { name: string; color: string }>> {
    return {};
  }
}

export class MockTranscriptProvider implements TranscriptProvider {
  readonly name = "mock-transcript";
  async getTranscript(): Promise<null> {
    return null;
  }
}
