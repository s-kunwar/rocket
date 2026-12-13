import type { SessionManager } from "./session-manager";
import type { GraphHost } from "./graph-host";
import type { ScreenshotManager } from "./screenshot-manager";
import type { HandoffManager } from "./handoff-manager";
import type { ProviderCoordinator } from "./provider-coordinator";
import { log } from "@shared/logger";

const logger = log("tablet");

export interface TabletOpenOptions {
  taskTabId?: number;
  useNotebook?: boolean;
}

export class TabletManager {
  private boardWindowId: number | null = null;
  private boardTabId: number | null = null;
  private watching = false;
  private captureTimer: ReturnType<typeof setInterval> | null = null;
  private lastFrameHash = "";
  private lastInkTime = 0;
  private seq = 0;

  constructor(
    private sessions: SessionManager,
    private graph: GraphHost,
    private screenshots: ScreenshotManager,
    private handoff: HandoffManager,
    private providers?: ProviderCoordinator
  ) {}

  async open(options: TabletOpenOptions = {}): Promise<{ windowId: number; tabId: number }> {
    if (this.boardWindowId !== null) {
      await chrome.windows.update(this.boardWindowId, { focused: true });
      return { windowId: this.boardWindowId, tabId: this.boardTabId! };
    }

    const url = options.useNotebook
      ? chrome.runtime.getURL("notebook.html")
      : "https://excalidraw.com";

    const displays = await chrome.system.display.getInfo().catch(() => []);
    const secondary = displays.find((d) => d.isPrimary === false);

    const win = await chrome.windows.create({
      url,
      type: "normal",
      focused: true,
      ...(secondary
        ? { left: secondary.bounds.left, top: secondary.bounds.top, width: secondary.bounds.width, height: secondary.bounds.height }
        : {}),
    });

    this.boardWindowId = win?.id ?? null;
    this.boardTabId = win?.tabs?.[0]?.id ?? null;

    if (options.taskTabId) {
      await this.handoff.initiateHandoff(options.taskTabId, "board", url);
    }

    logger.info("Tablet board opened", { windowId: this.boardWindowId, url });
    return { windowId: this.boardWindowId!, tabId: this.boardTabId! };
  }

  async openNotebook(): Promise<{ windowId: number; tabId: number }> {
    return this.open({ useNotebook: true });
  }

  async close(): Promise<void> {
    this.stopWatching();
    if (this.boardWindowId !== null) {
      await chrome.windows.remove(this.boardWindowId).catch(() => {});
      this.boardWindowId = null;
      this.boardTabId = null;
    }
  }

  startWatching(taskTabId: number): void {
    if (this.watching) return;
    this.watching = true;
    this.captureTimer = setInterval(() => this.captureLoop(taskTabId), 600);
    logger.info("Tablet watching started", { taskTabId });
  }

  stopWatching(): void {
    this.watching = false;
    if (this.captureTimer) {
      clearInterval(this.captureTimer);
      this.captureTimer = null;
    }
  }

  isWatching(): boolean {
    return this.watching;
  }

  private async captureLoop(taskTabId: number): Promise<void> {
    if (!this.boardTabId || !this.watching) return;
    try {
      const frame = await this.screenshots.captureTab(this.boardTabId, { format: "jpeg", quality: 60, maxWidth: 800 });
      const hash = this.hashFrame(frame);
      const now = Date.now();
      const changed = hash !== this.lastFrameHash;
      if (changed) {
        this.lastFrameHash = hash;
        this.lastInkTime = now;
      }
      const paused = now - this.lastInkTime > 2500;
      const stalled = now - this.lastInkTime > 15000;
      if ((changed && paused) || stalled) {
        await this.judgeFrame(taskTabId, frame, stalled ? "stall" : "pause");
      }
    } catch (e) {
      logger.debug("Tablet capture skipped", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  private hashFrame(dataUrl: string): string {
    let h = 0;
    const step = Math.max(1, Math.floor(dataUrl.length / 200));
    for (let i = 0; i < dataUrl.length; i += step) {
      h = ((h << 5) - h + dataUrl.charCodeAt(i)) | 0;
    }
    return String(h);
  }

  private async judgeFrame(taskTabId: number, frame: string, reason: string): Promise<void> {
    if (!this.providers) return;
    this.seq++;
    try {
      const taskTab = await chrome.tabs.get(taskTabId).catch(() => null);
      const taskImage = taskTab ? await this.screenshots.captureTab(taskTabId, { format: "jpeg", quality: 60, maxWidth: 800 }).catch(() => undefined) : undefined;
      const judgement = await this.providers.judgeInk({
        frame,
        taskImage,
        taskTitle: taskTab?.title,
        taskUrl: taskTab?.url,
        previousLines: [],
        reason,
        seq: this.seq,
      });
      await chrome.runtime.sendMessage({ type: "tablet.judgement", payload: judgement }).catch(() => {});
      if (judgement.solved) {
        await this.graph.recordEvent({ type: "step_completed", stepId: "tablet", timestamp: Date.now(), details: { evidence: "tablet solved" } });
      }
    } catch (e) {
      logger.warn("Tablet judge failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  onWindowRemoved(windowId: number): void {
    if (windowId === this.boardWindowId) {
      this.boardWindowId = null;
      this.boardTabId = null;
      this.stopWatching();
    }
  }
}
