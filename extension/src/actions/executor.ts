import type { AgentAction, ActionResult, PageSummary } from "@shared/types";
import type { PageUnderstanding } from "../page-understanding";
import { log } from "@shared/logger";

const logger = log("executor");

export class Executor {
  private cancelled = false;

  constructor(private pageUnderstanding: PageUnderstanding) {}

  cancel(): void {
    this.cancelled = true;
  }

  async execute(action: AgentAction, page: PageSummary): Promise<ActionResult> {
    this.cancelled = false;
    const startUrl = location.href;
    try {
      const result = await this.dispatch(action, page);
      const urlChanged = location.href !== startUrl;
      return { ...result, urlChanged, timestamp: Date.now() };
    } catch (e) {
      return {
        success: false,
        action,
        error: e instanceof Error ? e.message : String(e),
        timestamp: Date.now(),
      };
    }
  }

  private async dispatch(action: AgentAction, page: PageSummary): Promise<Omit<ActionResult, "timestamp">> {
    const el = (id?: string) => (id ? this.pageUnderstanding.getElementById(id) : undefined);
    const scrollInto = (node?: Element) => node?.scrollIntoView({ block: "center", behavior: "smooth" });

    switch (action.action) {
      case "observe":
        return { success: true, action, observation: await this.pageUnderstanding.extractPage() };
      case "speak":
      case "explain":
      case "finish":
        return { success: true, action };
      case "ask_user":
      case "ask_confirmation":
        return { success: true, action };
      case "highlight":
      case "point_to": {
        const node = el(action.elementId);
        scrollInto(node);
        return { success: !!node, action, error: node ? undefined : "Element not found" };
      }
      case "click": {
        const node = el(action.elementId) as HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        scrollInto(node);
        node.click();
        return { success: true, action };
      }
      case "double_click": {
        const node = el(action.elementId) as HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        scrollInto(node);
        node.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
        node.click();
        node.click();
        return { success: true, action };
      }
      case "right_click": {
        const node = el(action.elementId) as HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        scrollInto(node);
        node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        return { success: true, action };
      }
      case "hover": {
        const node = el(action.elementId) as HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        scrollInto(node);
        node.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
        node.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        return { success: true, action };
      }
      case "drag": {
        const from = el(action.fromElementId) as HTMLElement | undefined;
        const to = el(action.toElementId) as HTMLElement | undefined;
        if (!from || !to) return { success: false, action, error: "Drag elements not found" };
        const fr = from.getBoundingClientRect();
        const tr = to.getBoundingClientRect();
        const opts = { bubbles: true, cancelable: true, clientX: fr.left + fr.width / 2, clientY: fr.top + fr.height / 2 };
        from.dispatchEvent(new MouseEvent("mousedown", opts));
        from.dispatchEvent(new MouseEvent("mousemove", { ...opts, clientX: tr.left + tr.width / 2, clientY: tr.top + tr.height / 2 }));
        to.dispatchEvent(new MouseEvent("mouseup", { ...opts, clientX: tr.left + tr.width / 2, clientY: tr.top + tr.height / 2 }));
        to.dispatchEvent(new MouseEvent("drop", { bubbles: true, cancelable: true }));
        return { success: true, action };
      }
      case "focus": {
        const node = el(action.elementId) as HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        scrollInto(node);
        node.focus();
        return { success: true, action };
      }
      case "type": {
        const node = el(action.elementId) as HTMLInputElement | HTMLTextAreaElement | HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        scrollInto(node);
        node.focus();
        this.setValue(node, action.text);
        return { success: true, action };
      }
      case "clear": {
        const node = el(action.elementId) as HTMLInputElement | HTMLTextAreaElement | HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        this.setValue(node, "");
        return { success: true, action };
      }
      case "select": {
        const node = el(action.elementId) as HTMLSelectElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        node.value = action.value;
        node.dispatchEvent(new Event("change", { bubbles: true }));
        node.dispatchEvent(new Event("input", { bubbles: true }));
        return { success: true, action };
      }
      case "press_enter": {
        const node = el(action.elementId) as HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        node.focus();
        node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        node.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
          const form = node.closest("form");
          if (form) form.requestSubmit();
        }
        return { success: true, action };
      }
      case "press_key": {
        const node = el(action.elementId) as HTMLElement | undefined;
        if (!node) return { success: false, action, error: "Element not found" };
        node.focus();
        node.dispatchEvent(new KeyboardEvent("keydown", { key: action.key, bubbles: true, cancelable: true }));
        node.dispatchEvent(new KeyboardEvent("keyup", { key: action.key, bubbles: true, cancelable: true }));
        return { success: true, action };
      }
      case "scroll": {
        const amt = action.amount || 400;
        const dx = action.direction === "left" ? -amt : action.direction === "right" ? amt : 0;
        const dy = action.direction === "up" ? -amt : action.direction === "down" ? amt : 0;
        window.scrollBy({ left: dx, top: dy, behavior: "smooth" });
        return { success: true, action };
      }
      case "scroll_to": {
        const node = el(action.elementId);
        if (!node) return { success: false, action, error: "Element not found" };
        scrollInto(node);
        return { success: true, action };
      }
      case "navigate":
        location.href = action.url;
        return { success: true, action, urlChanged: true };
      case "open_tab":
        window.open(action.url, "_blank");
        return { success: true, action };
      case "switch_tab":
        return { success: true, action };
      case "go_back":
        history.back();
        return { success: true, action, urlChanged: true };
      case "wait":
        await new Promise((r) => setTimeout(r, Math.min(action.ms, 30000)));
        return { success: true, action };
      case "look_up":
      case "make_plan":
      case "show_plan":
      case "sketch":
        return { success: true, action };
      case "video": {
        const video = document.querySelector("video") as HTMLVideoElement | null;
        if (!video) return { success: false, action, error: "No video element" };
        const va = action.videoAction;
        switch (va.type) {
          case "play": void video.play().catch(() => {}); break;
          case "pause": video.pause(); break;
          case "seek":
            if (va.timestamp !== undefined) video.currentTime = va.timestamp;
            else if (va.offset !== undefined) video.currentTime += va.offset;
            break;
          case "rate": if (va.rate) video.playbackRate = va.rate; break;
          case "chapter": break;
        }
        return { success: true, action };
      }
      default:
        return { success: false, action, error: `Unknown action: ${(action as { action: string }).action}` };
    }
  }

  private setValue(node: HTMLInputElement | HTMLTextAreaElement | HTMLElement, text: string): void {
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      const proto = node instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(node, text);
      else node.value = text;
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (node.isContentEditable) {
      node.focus();
      document.execCommand("selectAll", false);
      document.execCommand("insertText", false, text);
      node.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
}
