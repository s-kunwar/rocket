import { CompanionController } from "./controller";
import { log } from "@shared/logger";

const logger = log("content");

let controller: CompanionController | null = null;

async function initialize(): Promise<void> {
  if (location.protocol === "chrome:" || location.protocol === "chrome-extension:") return;
  if (document.getElementById("rocket-companion-host")) return;

  logger.info("Initializing Rocket content script", { url: location.href });
  try {
    controller = new CompanionController();
    await controller.mount();
    chrome.runtime.onMessage.addListener(handleMessage);
    window.addEventListener("beforeunload", () => {
      void controller?.unmount();
    });
    logger.info("Rocket content script ready");
  } catch (e) {
    console.error("[Rocket] Content script init failed", e);
    logger.error("Content script init failed", { error: e instanceof Error ? e.message : String(e) });
  }
}

function handleMessage(request: { type: string; payload?: unknown }, _sender: chrome.runtime.MessageSender, sendResponse: (r: unknown) => void): boolean {
  if (!controller) {
    sendResponse({ ok: false, error: "Controller not initialized" });
    return false;
  }
  switch (request.type) {
    case "companion.toggle":
      controller.togglePanel();
      sendResponse({ ok: true });
      break;
    case "companion.contextMenu":
      void controller.handleContextMenu(request.payload as { action: string; selection: string; url?: string });
      sendResponse({ ok: true });
      break;
    case "voice.toggle":
      controller.toggleVoice();
      sendResponse({ ok: true });
      break;
    case "agent.resumeLoop":
      controller.resumeAgentLoop();
      sendResponse({ ok: true });
      break;
    case "settings.update":
      controller.updateSettings(request.payload as never);
      sendResponse({ ok: true });
      break;
    default:
      sendResponse({ ok: false, error: `Unknown message: ${request.type}` });
  }
  return true;
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void initialize());
} else {
  void initialize();
}

export { controller };
