import type { AgentAction } from "@shared/types";
import type { PageUnderstanding } from "../page-understanding";
import { log } from "@shared/logger";

const logger = log("overlay");

export class OverlayManager {
  private highlightEl: HTMLDivElement | null = null;
  private beamEl: HTMLDivElement | null = null;
  private labelEl: HTMLDivElement | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private pageUnderstanding?: PageUnderstanding) {}

  announceAction(action: AgentAction): void {
    const elementId = (action as { elementId?: string }).elementId;
    if (elementId && this.pageUnderstanding) {
      const node = this.pageUnderstanding.getElementById(elementId);
      if (node) this.highlight(node, action.action);
    }
    document.dispatchEvent(new CustomEvent("rocket:act", { detail: { action } }));
  }

  highlight(node: Element, label?: string): void {
    this.clear();
    const rect = node.getBoundingClientRect();
    this.highlightEl = document.createElement("div");
    this.highlightEl.style.cssText = `
      position: fixed; left: ${rect.left - 4}px; top: ${rect.top - 4}px;
      width: ${rect.width + 8}px; height: ${rect.height + 8}px;
      border: 3px solid #f59e0b; border-radius: 8px; pointer-events: none;
      z-index: 2147483646; box-shadow: 0 0 0 4px rgba(245,158,11,0.25);
      transition: all 0.2s ease;
    `;
    document.documentElement.appendChild(this.highlightEl);

    if (label) {
      this.labelEl = document.createElement("div");
      this.labelEl.textContent = label;
      this.labelEl.style.cssText = `
        position: fixed; left: ${rect.left}px; top: ${Math.max(4, rect.top - 28)}px;
        background: #f59e0b; color: #111; font: 600 12px system-ui; padding: 2px 8px;
        border-radius: 999px; pointer-events: none; z-index: 2147483646;
      `;
      document.documentElement.appendChild(this.labelEl);
    }

    this.hideTimer = setTimeout(() => this.clear(), 4000);
  }

  pointTo(node: Element): void {
    this.highlight(node, "👀");
  }

  clear(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.highlightEl?.remove();
    this.beamEl?.remove();
    this.labelEl?.remove();
    this.highlightEl = null;
    this.beamEl = null;
    this.labelEl = null;
  }
}
