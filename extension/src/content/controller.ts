import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { PageUnderstanding } from "../page-understanding";
import { AgentLoop } from "../agent/loop";
import { ProactiveEngine } from "../proactive/engine";
import { VoiceController, type VoiceState } from "../voice/controller";
import { CompanionRoot } from "../components/CompanionRoot";
import type { PetState } from "../components/pet/SpritePet";
import type { PageSummary, ConversationTurn, DiagramPlan, CharacterManifest, UserSettings, AgentAction, ActionResult } from "@shared/types";
import { DEFAULT_SETTINGS } from "../settings";
import { log } from "@shared/logger";

const logger = log("controller");

type SendFn = (req: { type: string; payload?: unknown }) => Promise<{ ok: boolean; data?: unknown; error?: string }>;

interface BubbleState { text: string; buttons?: Array<{ label: string; action: string }> }

export class CompanionController {
  private host: HTMLDivElement | null = null;
  private root: Root | null = null;
  private pageUnderstanding = new PageUnderstanding();
  private agentLoop: AgentLoop;
  private proactive: ProactiveEngine;
  private voice: VoiceController;

  private currentPage: PageSummary | null = null;
  private conversation: ConversationTurn[] = [];
  private panelOpen = false;
  private panelMinimized = false;
  private petState: PetState = "idle";
  private audioLevel = 0;
  private voiceState: VoiceState = "idle";
  private status = "";
  private bubble: BubbleState | null = null;
  private diagram: DiagramPlan | null = null;
  private manifest: CharacterManifest | null = null;
  private settings: UserSettings = { ...DEFAULT_SETTINGS };
  private mounted = false;
  private bubbleTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.agentLoop = new AgentLoop(
      (req) => this.sendToBackground(req),
      this.pageUnderstanding,
      (text) => this.handleSay(text),
      (action, result) => this.handleActionResult(action, result)
    );
    this.proactive = new ProactiveEngine(
      (req) => this.sendToBackground(req),
      (offer) => this.showBubble(offer, [{ label: "Yes", action: "hint" }, { label: "I'm good", action: "decline" }]),
      (text) => this.showBubble(text)
    );
    this.voice = new VoiceController(
      (text, isFinal) => this.handleTranscript(text, isFinal),
      (state, level) => {
        this.voiceState = state;
        this.audioLevel = level;
        if (state === "listening") this.setPetState("listening");
        else if (state === "speaking") this.setPetState("speaking");
        else if (state === "processing") this.setPetState("thinking");
        this.render();
      },
      (status) => {
        this.status = status;
        this.render();
        setTimeout(() => { this.status = ""; this.render(); }, 5000);
      }
    );
  }

  async mount(): Promise<void> {
    if (this.mounted) return;
    this.mounted = true;

    this.host = document.createElement("div");
    this.host.id = "rocket-companion-host";
    this.host.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483647;pointer-events:none;";
    document.documentElement.appendChild(this.host);

    const shadow = this.host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; }
      :host { all: initial; }
    `;
    shadow.appendChild(style);

    const container = document.createElement("div");
    container.style.pointerEvents = "none";
    shadow.appendChild(container);
    this.root = createRoot(container);

    // Render immediately so the pet is visible even if background
    // round-trips or page extraction are slow or fail.
    this.render();

    await this.loadSettings();
    await this.loadManifest();
    await this.loadSession();

    this.pageUnderstanding.onChange((page) => this.onPageChange(page));
    try {
      await this.pageUnderstanding.start();
    } catch (e) {
      logger.warn("Page understanding failed to start", { error: e instanceof Error ? e.message : String(e) });
    }

    document.addEventListener("rocket:confirm-request", this.handleConfirmRequest as EventListener);
    document.addEventListener("click", this.handlePageClick, true);

    this.idleTimer = setInterval(() => this.idleTick(), 15000);

    this.render();
    logger.info("Companion mounted", { url: location.href });
  }

  async unmount(): Promise<void> {
    if (!this.mounted) return;
    this.mounted = false;
    this.proactive.getTracker();
    this.pageUnderstanding.stop();
    this.agentLoop.cancel();
    this.voice.stop();
    document.removeEventListener("rocket:confirm-request", this.handleConfirmRequest as EventListener);
    document.removeEventListener("click", this.handlePageClick, true);
    if (this.idleTimer) clearInterval(this.idleTimer);
    if (this.bubbleTimer) clearTimeout(this.bubbleTimer);
    this.root?.unmount();
    this.host?.remove();
    this.host = null;
    this.root = null;
  }

  private async loadSettings(): Promise<void> {
    try {
      const res = await this.sendToBackground({ type: "settings.get" });
      if (res.ok && res.data) {
        this.settings = { ...DEFAULT_SETTINGS, ...(res.data as UserSettings) };
        this.proactive.updateSettings(this.settings);
        this.voice.updateSettings(this.settings);
      }
    } catch {}
  }

  private async loadManifest(): Promise<void> {
    try {
      const url = chrome.runtime.getURL("characters/rabbit/manifest.json");
      const res = await fetch(url);
      if (res.ok) {
        const text = (await res.text()).replace(/^\uFEFF/, "");
        this.manifest = JSON.parse(text) as CharacterManifest;
      }
    } catch {
      this.manifest = {
        name: "rabbit",
        frameWidth: 128,
        frameHeight: 128,
        states: [
          { name: "idle", frames: 4, frameDuration: 200, loop: true, transitions: ["listening", "thinking"] },
          { name: "listening", frames: 2, frameDuration: 300, loop: true, transitions: ["thinking"] },
          { name: "thinking", frames: 2, frameDuration: 300, loop: true, transitions: ["speaking"] },
          { name: "speaking", frames: 2, frameDuration: 150, loop: true, transitions: ["idle"] },
        ],
      };
    }
  }

  private async loadSession(): Promise<void> {
    try {
      const res = await this.sendToBackground({ type: "session.get" });
      if (res.ok && res.data) {
        const session = res.data as { conversation?: ConversationTurn[]; panelOpen?: boolean };
        if (session.conversation) this.conversation = session.conversation;
        if (session.panelOpen !== undefined) this.panelOpen = session.panelOpen;
      }
    } catch {}
  }

  private onPageChange(page: PageSummary): void {
    this.currentPage = page;
    this.agentLoop.onPageChange(page);
    void this.proactive.onPageChange(page, this.getLearner(), this.conversation);
  }

  private getLearner() {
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

  private handlePageClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement;
    const label = target.getAttribute("aria-label") || target.textContent?.trim().slice(0, 40) || target.tagName;
    this.proactive.getTracker().recordClick(label, (target as HTMLButtonElement).disabled || false);
  };

  private handleConfirmRequest = (e: Event): void => {
    const detail = (e as CustomEvent).detail as { action: AgentAction };
    this.showBubble(`May I ${detail.action.action}?`, [
      { label: "Yes", action: "confirm-yes" },
      { label: "No", action: "confirm-no" },
    ]);
    this.pendingConfirmAction = detail.action;
  };

  private pendingConfirmAction: AgentAction | null = null;

  private handleSay(text: string): void {
    this.setPetState("speaking");
    if (this.settings.spokenReplies) {
      void this.voice.speak(text);
    }
    setTimeout(() => {
      if (this.petState === "speaking") this.setPetState("idle");
    }, Math.min(6000, text.length * 60 + 1000));
  }

  private handleActionResult(action: AgentAction, result: ActionResult): void {
    void this.sendToBackground({ type: "session.recordAction", payload: { action, result } });
    if (!result.success) {
      this.proactive.getTracker().recordFailedAction();
    }
    if (action.action === "sketch") {
      this.diagram = action.diagramPlan;
      this.setPetState("celebrate");
      setTimeout(() => this.setPetState("idle"), 2000);
    }
    if (action.action === "highlight" || action.action === "point_to") {
      this.setPetState("wave");
      setTimeout(() => this.setPetState("idle"), 1500);
    }
  }

  private handleTranscript(text: string, isFinal: boolean): void {
    if (!isFinal) {
      this.status = text;
      this.render();
      return;
    }
    this.status = "";
    void this.handleUserInput(text);
  }

  async handleUserInput(text: string): Promise<void> {
    if (!this.currentPage) {
      this.currentPage = await this.pageUnderstanding.extractPage();
    }
    const turn: ConversationTurn = { role: "user", text, timestamp: Date.now() };
    this.conversation.push(turn);
    await this.sendToBackground({ type: "session.addTurn", payload: { turn } });

    this.setPetState("thinking");
    this.status = "Thinking…";
    this.render();

    const signals = this.proactive.getTracker().computeSignals(this.currentPage);
    await this.agentLoop.run(text, this.currentPage, this.getLearner(), signals, this.conversation);

    this.status = "";
    if (this.petState === "thinking") this.setPetState("idle");
    this.render();
  }

  async handleContextMenu(payload: { action: string; selection: string; url?: string }): Promise<void> {
    const prompts: Record<string, string> = {
      explain: `Explain this: "${payload.selection}"`,
      summarize: `Summarize this: "${payload.selection}"`,
      read_aloud: `Read this aloud: "${payload.selection}"`,
      hint: `Give me a hint about: "${payload.selection}"`,
    };
    this.panelOpen = true;
    await this.handleUserInput(prompts[payload.action] || `Help with: "${payload.selection}"`);
  }

  togglePanel(): void {
    this.panelOpen = !this.panelOpen;
    this.panelMinimized = false;
    void this.sendToBackground({ type: "session.update", payload: { panelOpen: this.panelOpen } });
    this.render();
  }

  toggleVoice(): void {
    this.voice.toggle();
    this.render();
  }

  resumeAgentLoop(): void {
    if (this.currentPage) {
      void this.handleUserInput("Continue");
    }
  }

  updateSettings(settings: Partial<UserSettings>): void {
    this.settings = { ...this.settings, ...settings };
    this.proactive.updateSettings(this.settings);
    this.voice.updateSettings(this.settings);
    this.render();
  }

  private showBubble(text: string, buttons?: Array<{ label: string; action: string }>): void {
    this.bubble = { text, buttons };
    this.render();
    if (this.bubbleTimer) clearTimeout(this.bubbleTimer);
    if (!buttons) {
      this.bubbleTimer = setTimeout(() => {
        this.bubble = null;
        this.render();
      }, 6000);
    }
  }

  private handleBubbleButton(action: string): void {
    if (action === "confirm-yes") {
      document.dispatchEvent(new CustomEvent("rocket:confirm-result", { detail: { confirmed: true } }));
      this.bubble = null;
    } else if (action === "confirm-no") {
      document.dispatchEvent(new CustomEvent("rocket:confirm-result", { detail: { confirmed: false } }));
      this.bubble = null;
    } else if (action === "hint") {
      this.bubble = null;
      void this.handleUserInput("Yes, give me a hint");
    } else if (action === "decline") {
      this.bubble = null;
      if (this.currentPage) this.proactive.decline(this.currentPage.url);
    }
    this.render();
  }

  private setPetState(state: PetState): void {
    this.petState = state;
    this.render();
  }

  private idleTick(): void {
    if (this.petState === "idle" && Math.random() < 0.3) {
      const variants: PetState[] = ["idle_flick", "idle_tap", "idle_watch"];
      const v = variants[Math.floor(Math.random() * variants.length)] ?? "idle";
      this.setPetState(v);
      setTimeout(() => {
        if (this.petState === v) this.setPetState("idle");
      }, 2000);
    }
  }

  private render(): void {
    if (!this.root) return;
    const reduced = this.settings.reducedMotion === "on" || (this.settings.reducedMotion === "system" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    this.root.render(
      React.createElement(CompanionRoot, {
        manifest: this.manifest,
        petState: this.petState,
        audioLevel: this.audioLevel,
        panelOpen: this.panelOpen,
        panelMinimized: this.panelMinimized,
        conversation: this.conversation,
        bubble: this.bubble,
        diagram: this.diagram,
        voiceState: this.voiceState,
        status: this.status,
        onTogglePanel: () => this.togglePanel(),
        onSend: (text: string) => void this.handleUserInput(text),
        onToggleVoice: () => this.toggleVoice(),
        onBubbleButton: (a: string) => this.handleBubbleButton(a),
        onCloseDiagram: () => { this.diagram = null; this.render(); },
        onDiagramNodeClick: (label: string) => void this.handleUserInput(`Tell me more about "${label}"`),
        onPetClick: () => this.togglePanel(),
        reducedMotion: reduced,
      })
    );
  }

  private async sendToBackground(req: { type: string; payload?: unknown }): Promise<{ ok: boolean; data?: unknown; error?: string }> {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(req, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response || { ok: false, error: "No response" });
          }
        });
      } catch (e) {
        resolve({ ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    });
  }
}
