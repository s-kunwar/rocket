import type { PageSummary, StruggleSignals, LearnerState, ConversationTurn, UserSettings } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("proactive");

export interface SignalTrackerState {
  repeatedClicks: number;
  disabledControlHits: number;
  failedActions: number;
  validationErrors: number;
  incorrectAttempts: number;
  lastClickTime: number;
  lastClickTarget: string;
  problemStartTime: number;
  urlHistory: string[];
  deadEnds: number;
}

export class SignalTracker {
  private state: SignalTrackerState = {
    repeatedClicks: 0,
    disabledControlHits: 0,
    failedActions: 0,
    validationErrors: 0,
    incorrectAttempts: 0,
    lastClickTime: 0,
    lastClickTarget: "",
    problemStartTime: Date.now(),
    urlHistory: [],
    deadEnds: 0,
  };

  recordClick(target: string, disabled = false): void {
    const now = Date.now();
    if (target === this.state.lastClickTarget && now - this.state.lastClickTime < 2000) {
      this.state.repeatedClicks++;
    } else {
      this.state.repeatedClicks = 0;
    }
    if (disabled) this.state.disabledControlHits++;
    this.state.lastClickTime = now;
    this.state.lastClickTarget = target;
  }

  recordFailedAction(): void {
    this.state.failedActions++;
  }

  recordValidationError(): void {
    this.state.validationErrors++;
  }

  recordIncorrectAttempt(): void {
    this.state.incorrectAttempts++;
  }

  recordUrl(url: string): void {
    this.state.urlHistory.push(url);
    if (this.state.urlHistory.length > 20) this.state.urlHistory.shift();
  }

  recordDeadEnd(): void {
    this.state.deadEnds++;
  }

  resetProblem(): void {
    this.state.repeatedClicks = 0;
    this.state.disabledControlHits = 0;
    this.state.failedActions = 0;
    this.state.validationErrors = 0;
    this.state.incorrectAttempts = 0;
    this.state.problemStartTime = Date.now();
    this.state.deadEnds = 0;
  }

  computeSignals(page: PageSummary): StruggleSignals {
    const now = Date.now();
    const timeOnProblem = now - this.state.problemStartTime;
    const urlOscillation = this.computeOscillation();
    let level: StruggleSignals["level"] = "quiet";
    const score =
      this.state.repeatedClicks * 2 +
      this.state.disabledControlHits * 2 +
      this.state.failedActions +
      this.state.validationErrors * 2 +
      this.state.incorrectAttempts * 3 +
      this.state.deadEnds * 2 +
      (timeOnProblem > 60000 ? 2 : 0) +
      (urlOscillation > 3 ? 2 : 0);
    if (score >= 10) level = "speech";
    else if (score >= 6) level = "bubble";
    else if (score >= 3) level = "question";

    return {
      repeatedClicks: this.state.repeatedClicks,
      disabledControlHits: this.state.disabledControlHits,
      failedActions: this.state.failedActions,
      validationErrors: this.state.validationErrors + page.errors.length,
      incorrectAttempts: this.state.incorrectAttempts,
      timeOnProblem,
      urlOscillation,
      deadEnds: this.state.deadEnds,
      hesitationMs: 0,
      level,
    };
  }

  private computeOscillation(): number {
    const h = this.state.urlHistory;
    let count = 0;
    for (let i = 2; i < h.length; i++) {
      if (h[i] === h[i - 2] && h[i] !== h[i - 1]) count++;
    }
    return count;
  }
}

type SendFn = (req: { type: string; payload?: unknown }) => Promise<{ ok: boolean; data?: unknown; error?: string }>;

export class ProactiveEngine {
  private tracker = new SignalTracker();
  private cooldowns = new Map<string, number>();
  private declined = new Set<string>();
  private settings: UserSettings | null = null;
  private lastOfferTime = 0;

  constructor(
    private sendToBackground: SendFn,
    private onOffer: (offer: string, level: StruggleSignals["level"]) => void,
    private onBubble: (text: string) => void
  ) {}

  updateSettings(settings: UserSettings): void {
    this.settings = settings;
  }

  getTracker(): SignalTracker {
    return this.tracker;
  }

  async onPageChange(page: PageSummary, learner: LearnerState, conversation: ConversationTurn[]): Promise<void> {
    if (!this.settings?.proactiveHelp) return;
    this.tracker.recordUrl(page.url);
    const signals = this.tracker.computeSignals(page);
    if (signals.level === "quiet") return;

    const now = Date.now();
    const cooldownKey = page.url;
    const lastOffer = this.cooldowns.get(cooldownKey) || 0;
    if (now - lastOffer < 60000) return;
    if (this.declined.has(cooldownKey)) return;

    if (signals.level === "question") {
      this.onBubble("?");
      return;
    }

    try {
      const res = await this.sendToBackground({
        type: "agent.intervene",
        payload: { input: { page, signals, learner, conversation } },
      });
      if (res.ok && res.data) {
        const decision = res.data as { shouldIntervene: boolean; level: StruggleSignals["level"]; offer?: string };
        if (decision.shouldIntervene) {
          this.cooldowns.set(cooldownKey, now);
          this.lastOfferTime = now;
          if (decision.level === "speech" && decision.offer) {
            this.onOffer(decision.offer, "speech");
          } else if (decision.offer) {
            this.onBubble(decision.offer);
          }
        }
      }
    } catch (e) {
      logger.debug("Intervention check failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  decline(url: string): void {
    this.declined.add(url);
  }

  resetProblem(): void {
    this.tracker.resetProblem();
  }
}
