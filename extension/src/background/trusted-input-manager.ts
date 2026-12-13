import { log } from "@shared/logger";

const logger = log("trusted-input");

export interface TrustedInputRequest {
  type: "click" | "type" | "key" | "drag";
  x?: number;
  y?: number;
  text?: string;
  key?: string;
  fromX?: number;
  fromY?: number;
  toX?: number;
  toY?: number;
}

export class TrustedInputManager {
  private attachedTabs = new Set<number>();

  async execute(tabId: number, request: TrustedInputRequest): Promise<{ success: boolean; error?: string }> {
    try {
      await this.ensureAttached(tabId);
      const target = { tabId } as chrome.debugger.Debuggee;

      switch (request.type) {
        case "click": {
          await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
            type: "mousePressed", x: request.x || 0, y: request.y || 0, button: "left", clickCount: 1,
          });
          await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
            type: "mouseReleased", x: request.x || 0, y: request.y || 0, button: "left", clickCount: 1,
          });
          break;
        }
        case "type": {
          for (const ch of request.text || "") {
            await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
              type: "char", text: ch, unmodifiedText: ch,
            });
          }
          break;
        }
        case "key": {
          await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
            type: "keyDown", key: request.key || "", code: request.key || "",
          });
          await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
            type: "keyUp", key: request.key || "", code: request.key || "",
          });
          break;
        }
        case "drag": {
          await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
            type: "mousePressed", x: request.fromX || 0, y: request.fromY || 0, button: "left", clickCount: 1,
          });
          await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
            type: "mouseMoved", x: request.toX || 0, y: request.toY || 0, button: "left",
          });
          await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
            type: "mouseReleased", x: request.toX || 0, y: request.toY || 0, button: "left", clickCount: 1,
          });
          break;
        }
      }
      return { success: true };
    } catch (e) {
      logger.warn("Trusted input failed", { error: e instanceof Error ? e.message : String(e) });
      return { success: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private async ensureAttached(tabId: number): Promise<void> {
    if (this.attachedTabs.has(tabId)) return;
    await chrome.debugger.attach({ tabId }, "1.3");
    this.attachedTabs.add(tabId);
  }

  async detach(tabId: number): Promise<void> {
    if (!this.attachedTabs.has(tabId)) return;
    try {
      await chrome.debugger.detach({ tabId });
    } catch {}
    this.attachedTabs.delete(tabId);
  }

  onTabClosed(tabId: number): void {
    this.attachedTabs.delete(tabId);
  }
}
