import type { ConversationTurn, LearnerState, AgentAction, ActionResult } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("session-manager");

const MAX_HISTORY = 40;
const SESSION_TTL = 24 * 60 * 60 * 1000;

export interface PendingLoop {
  goal: string;
  steps: number;
  maxSteps: number;
  conversationSnapshot: ConversationTurn[];
  learnerSnapshot: LearnerState;
  startedAt: number;
}

export interface SessionData {
  tabId: number;
  conversation: ConversationTurn[];
  learner: LearnerState;
  panelOpen: boolean;
  panelMinimized: boolean;
  voiceEnabled: boolean;
  proactiveEnabled: boolean;
  cooldowns: Record<string, number>;
  urlTrail: string[];
  pendingLoop: PendingLoop | null;
  lastActivity: number;
  createdAt: number;
}

export function defaultLearner(): LearnerState {
  return {
    concepts: [],
    misconceptions: [],
    diagnostics: {
      accuracy: 0, precision: 0, recallAfterTime: 0, retention: 0, curiosity: 0,
      interests: [], fadingConcepts: [], reviewNeeds: [], helpAcceptance: 0,
      independence: 0, resourceEfficacy: {},
    },
    lastUpdated: Date.now(),
  };
}

export class SessionManager {
  private sessions = new Map<number, SessionData>();
  private activeTabId: number | null = null;
  private proactivePaused = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.load();
    setInterval(() => this.cleanup(), 5 * 60 * 1000);
  }

  private async load(): Promise<void> {
    try {
      const data = await chrome.storage.session.get("rocket.sessions");
      const raw = data["rocket.sessions"] as string | undefined;
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, SessionData>;
        for (const [tabId, session] of Object.entries(parsed)) {
          this.sessions.set(parseInt(tabId, 10), session);
        }
      }
    } catch (e) {
      logger.warn("Session load failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 300);
  }

  private async save(): Promise<void> {
    try {
      const obj: Record<string, SessionData> = {};
      for (const [tabId, session] of this.sessions.entries()) obj[String(tabId)] = session;
      await chrome.storage.session.set({ "rocket.sessions": JSON.stringify(obj) });
    } catch (e) {
      logger.warn("Session save failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [tabId, session] of this.sessions.entries()) {
      if (now - session.lastActivity > SESSION_TTL) this.sessions.delete(tabId);
    }
    this.scheduleSave();
  }

  getSession(tabId: number): SessionData | undefined {
    const s = this.sessions.get(tabId);
    if (s) s.lastActivity = Date.now();
    return s;
  }

  getOrCreateSession(tabId: number, url = ""): SessionData {
    let s = this.sessions.get(tabId);
    if (!s) {
      s = {
        tabId,
        conversation: [],
        learner: defaultLearner(),
        panelOpen: false,
        panelMinimized: false,
        voiceEnabled: false,
        proactiveEnabled: true,
        cooldowns: {},
        urlTrail: url ? [url] : [],
        pendingLoop: null,
        lastActivity: Date.now(),
        createdAt: Date.now(),
      };
      this.sessions.set(tabId, s);
      this.scheduleSave();
    }
    return s;
  }

  async updateSession(tabId: number, updates: Partial<SessionData>): Promise<void> {
    const s = this.getOrCreateSession(tabId);
    Object.assign(s, updates, { lastActivity: Date.now() });
    this.scheduleSave();
  }

  async addTurn(tabId: number, turn: ConversationTurn): Promise<void> {
    const s = this.getOrCreateSession(tabId);
    s.conversation.push(turn);
    if (s.conversation.length > MAX_HISTORY) s.conversation = s.conversation.slice(-MAX_HISTORY);
    s.lastActivity = Date.now();
    this.scheduleSave();
  }

  async recordAction(tabId: number, action: AgentAction, result: ActionResult): Promise<void> {
    const s = this.getOrCreateSession(tabId);
    const last = s.conversation[s.conversation.length - 1];
    if (last && last.role === "assistant") {
      last.action = action;
      last.result = result;
    }
    s.lastActivity = Date.now();
    this.scheduleSave();
  }

  async updateLearner(tabId: number, learner: Partial<LearnerState>): Promise<void> {
    const s = this.getOrCreateSession(tabId);
    s.learner = { ...s.learner, ...learner, lastUpdated: Date.now() };
    this.scheduleSave();
  }

  async startPendingLoop(tabId: number, goal: string, maxSteps = 6): Promise<void> {
    const s = this.getOrCreateSession(tabId);
    s.pendingLoop = {
      goal,
      steps: 0,
      maxSteps,
      conversationSnapshot: [...s.conversation],
      learnerSnapshot: { ...s.learner },
      startedAt: Date.now(),
    };
    this.scheduleSave();
  }

  async incrementLoopStep(tabId: number): Promise<boolean> {
    const s = this.sessions.get(tabId);
    if (!s?.pendingLoop) return false;
    s.pendingLoop.steps++;
    if (s.pendingLoop.steps >= s.pendingLoop.maxSteps) {
      s.pendingLoop = null;
      this.scheduleSave();
      return false;
    }
    this.scheduleSave();
    return true;
  }

  async resumePendingLoop(tabId: number): Promise<void> {
    const s = this.sessions.get(tabId);
    if (!s?.pendingLoop) return;
    s.conversation = s.pendingLoop.conversationSnapshot;
    s.learner = s.pendingLoop.learnerSnapshot;
    this.scheduleSave();
    try {
      await chrome.tabs.sendMessage(tabId, { type: "agent.resumeLoop" });
    } catch {}
  }

  async clearPendingLoop(tabId: number): Promise<void> {
    const s = this.sessions.get(tabId);
    if (s) {
      s.pendingLoop = null;
      this.scheduleSave();
    }
  }

  setActiveTab(tabId: number): void {
    this.activeTabId = tabId;
  }

  getActiveTab(): number | null {
    return this.activeTabId;
  }

  onTabClosed(tabId: number): void {
    this.sessions.delete(tabId);
    this.scheduleSave();
  }

  pauseProactiveAll(): void { this.proactivePaused = true; }
  resumeProactiveAll(): void { this.proactivePaused = false; }
  isProactivePaused(): boolean { return this.proactivePaused; }

  toAgentSession(tabId: number): { conversation: ConversationTurn[]; learner: LearnerState; pendingLoop: PendingLoop | null } | null {
    const s = this.sessions.get(tabId);
    if (!s) return null;
    return { conversation: s.conversation, learner: s.learner, pendingLoop: s.pendingLoop };
  }
}
