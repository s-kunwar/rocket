import type { AgentInput, AgentDecision, AgentAction, ActionResult, PageSummary, ConversationTurn, StruggleSignals, LearnerState } from "@shared/types";
import { Executor } from "../actions/executor";
import { Policy } from "../actions/policy";
import { OverlayManager } from "../actions/overlay";
import type { PageUnderstanding } from "../page-understanding";
import { log } from "@shared/logger";

const logger = log("agent-loop");

const MAX_STEPS = 6;
const MAX_CROSS_NAV = 14;

interface LoopContext {
  goal: string;
  steps: number;
  crossNavSteps: number;
  conversation: ConversationTurn[];
  learner: LearnerState;
  signals: StruggleSignals;
  lastElementId?: string;
  screenshot?: string;
}

type SendFn = (req: { type: string; payload?: unknown }) => Promise<{ ok: boolean; data?: unknown; error?: string }>;

export class AgentLoop {
  private executor: Executor;
  private policy = new Policy();
  private overlay: OverlayManager;
  private context: LoopContext | null = null;
  private cancelled = false;
  private paused = false;

  constructor(
    private sendToBackground: SendFn,
    private pageUnderstanding: PageUnderstanding,
    private onSay?: (text: string) => void,
    private onAction?: (action: AgentAction, result: ActionResult) => void
  ) {
    this.executor = new Executor(pageUnderstanding);
    this.overlay = new OverlayManager(pageUnderstanding);
  }

  async run(utterance: string, page: PageSummary, learner: LearnerState, signals: StruggleSignals, conversation: ConversationTurn[] = []): Promise<void> {
    if (this.context) this.cancel();
    this.cancelled = false;
    this.paused = false;
    this.context = {
      goal: utterance,
      steps: 0,
      crossNavSteps: 0,
      conversation: [...conversation],
      learner,
      signals,
    };
    try {
      await this.runLoop(utterance, page);
    } finally {
      this.context = null;
    }
  }

  private async runLoop(utterance: string, initialPage: PageSummary): Promise<void> {
    let page = initialPage;
    while (this.context && !this.cancelled) {
      if (this.paused) {
        await this.waitResume();
        if (this.cancelled) break;
      }
      const ctx = this.context;
      if (ctx.steps >= MAX_STEPS) {
        await this.speak("I've taken quite a few steps. Want me to keep going?");
        break;
      }
      if (ctx.crossNavSteps >= MAX_CROSS_NAV) break;
      ctx.steps++;

      const input: AgentInput = {
        utterance: ctx.steps === 1 ? utterance : "",
        goal: ctx.goal,
        conversation: ctx.conversation,
        page,
        recentActions: [],
        signals: ctx.signals,
        learner: ctx.learner,
        lastElementId: ctx.lastElementId,
        screenshot: ctx.screenshot,
      };

      const res = await this.sendToBackground({ type: "agent.decide", payload: { input } });
      if (!res.ok || !res.data) {
        logger.error("Decide failed", { error: res.error });
        await this.speak("I'm having trouble thinking right now. Try me again in a moment.");
        break;
      }

      const decision = res.data as AgentDecision;
      const result = await this.executeAction(decision.action, page);
      ctx.conversation.push({
        role: "assistant",
        text: decision.say || "",
        timestamp: Date.now(),
        action: decision.action,
        result,
      });
      this.onAction?.(decision.action, result);

      if (result.urlChanged) {
        ctx.crossNavSteps++;
        await new Promise((r) => setTimeout(r, 800));
        page = await this.pageUnderstanding.extractPage();
        continue;
      }
      if (result.observation) page = result.observation;

      if (decision.done) {
        if (decision.say) await this.speak(decision.say);
        break;
      }
      if (decision.say) await this.speak(decision.say);
    }
  }

  private async executeAction(action: AgentAction, page: PageSummary): Promise<ActionResult> {
    const elementId = (action as { elementId?: string }).elementId;
    const element = elementId ? page.elements.find((e) => e.id === elementId) : undefined;

    if (this.policy.isForbidden(action, element)) {
      return { success: false, action, error: "Action forbidden by policy", timestamp: Date.now() };
    }
    if (this.policy.requiresConfirmation(action)) {
      const confirmed = await this.requestConfirmation(action);
      if (!confirmed) return { success: false, action, error: "User declined", timestamp: Date.now() };
    }

    this.overlay.announceAction(action);
    const result = await this.executor.execute(action, page);
    await new Promise((r) => setTimeout(r, 150));
    const observation = await this.pageUnderstanding.extractPage().catch(() => undefined);
    return { ...result, observation: observation || result.observation };
  }

  private async requestConfirmation(action: AgentAction): Promise<boolean> {
    return new Promise((resolve) => {
      const handler = (e: Event) => {
        const detail = (e as CustomEvent).detail as { confirmed?: boolean };
        document.removeEventListener("rocket:confirm-result", handler);
        resolve(!!detail?.confirmed);
      };
      document.addEventListener("rocket:confirm-result", handler);
      document.dispatchEvent(new CustomEvent("rocket:confirm-request", { detail: { action } }));
      setTimeout(() => {
        document.removeEventListener("rocket:confirm-result", handler);
        resolve(false);
      }, 30000);
    });
  }

  private async speak(text: string): Promise<void> {
    this.onSay?.(text);
  }

  private async waitResume(): Promise<void> {
    return new Promise((resolve) => {
      const check = setInterval(() => {
        if (!this.paused || this.cancelled) {
          clearInterval(check);
          resolve();
        }
      }, 100);
    });
  }

  onPageChange(_page: PageSummary): void {}

  cancel(): void {
    this.cancelled = true;
    this.paused = false;
    this.executor.cancel();
  }

  pause(): void { this.paused = true; }
  resume(): void { this.paused = false; }
  isRunning(): boolean { return this.context !== null; }
}
