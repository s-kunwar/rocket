import type { SessionManager } from "./session-manager";
import type { GraphHost } from "./graph-host";
import { log } from "@shared/logger";

const logger = log("handoff");

export type PageRole = "kid" | "parent" | "board";

export interface HandoffRecord {
  stage: "requested" | "gone" | "arrived";
  fromRole: PageRole;
  toRole: PageRole;
  fromTabId: number;
  targetUrl?: string;
  graphSnapshot?: unknown;
  summary?: string;
  timestamp: number;
}

const JUMP_KEY = "rocket.jump";
const ARRIVE_KEY = "rocket.arrive";

export class HandoffManager {
  constructor(
    private sessions: SessionManager,
    private graph: GraphHost
  ) {}

  async initiateHandoff(fromTabId: number, toRole: PageRole, targetUrl?: string): Promise<void> {
    const session = this.sessions.getSession(fromTabId);
    const graphSnapshot = await this.graph.getGraph();
    const record: HandoffRecord = {
      stage: "requested",
      fromRole: "kid",
      toRole,
      fromTabId,
      targetUrl,
      graphSnapshot,
      summary: session ? `Conversation: ${session.conversation.length} turns` : undefined,
      timestamp: Date.now(),
    };
    await chrome.storage.local.set({ [JUMP_KEY]: record });
    logger.info("Handoff initiated", { toRole, targetUrl });
  }

  async markGone(fromTabId: number): Promise<void> {
    const data = await chrome.storage.local.get(JUMP_KEY);
    const record = data[JUMP_KEY] as HandoffRecord | undefined;
    if (record && record.fromTabId === fromTabId) {
      record.stage = "gone";
      record.timestamp = Date.now();
      await chrome.storage.local.set({ [JUMP_KEY]: record });
    }
  }

  async markArrived(toTabId: number, role: PageRole): Promise<HandoffRecord | null> {
    const data = await chrome.storage.local.get(JUMP_KEY);
    const record = data[JUMP_KEY] as HandoffRecord | undefined;
    if (!record) return null;
    if (Date.now() - record.timestamp > 30000) {
      await chrome.storage.local.remove(JUMP_KEY);
      return null;
    }
    record.stage = "arrived";
    record.timestamp = Date.now();
    await chrome.storage.local.set({ [JUMP_KEY]: record, [ARRIVE_KEY]: { tabId: toTabId, role, timestamp: Date.now() } });
    logger.info("Handoff arrived", { role, toTabId });
    return record;
  }

  async clearStale(): Promise<void> {
    const data = await chrome.storage.local.get(JUMP_KEY);
    const record = data[JUMP_KEY] as HandoffRecord | undefined;
    if (record && Date.now() - record.timestamp > 30000) {
      await chrome.storage.local.remove([JUMP_KEY, ARRIVE_KEY]);
    }
  }
}
