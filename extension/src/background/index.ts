import { ProviderCoordinator } from "./provider-coordinator";
import { SessionManager } from "./session-manager";
import { GraphHost } from "./graph-host";
import { TabletManager } from "./tablet-manager";
import { ScreenshotManager } from "./screenshot-manager";
import { TrustedInputManager } from "./trusted-input-manager";
import { HandoffManager } from "./handoff-manager";
import { SettingsManager } from "../settings";
import { log } from "@shared/logger";

const logger = log("background");

const settingsManager = new SettingsManager();
const providers = new ProviderCoordinator();
const sessions = new SessionManager();
const graph = new GraphHost();
const screenshots = new ScreenshotManager();
const trustedInput = new TrustedInputManager();
const handoff = new HandoffManager(sessions, graph);
const tablet = new TabletManager(sessions, graph, screenshots, handoff, providers);

let initialized = false;
let offscreenReady: Promise<void> | null = null;

async function ensureOffscreen(): Promise<void> {
  if (offscreenReady) return offscreenReady;
  offscreenReady = (async () => {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    if (contexts.length === 0) {
      await chrome.offscreen.createDocument({
        url: "offscreen.html",
        reasons: [chrome.offscreen.Reason.USER_MEDIA],
        justification: "Microphone capture and speech playback for voice mode",
      });
    }
  })().catch((e) => {
    offscreenReady = null;
    throw e;
  });
  return offscreenReady;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "voice") return;
  void ensureOffscreen().then(() => {
    const relay = chrome.runtime.connect({ name: "voice" });
    port.onMessage.addListener((msg) => relay.postMessage(msg));
    relay.onMessage.addListener((msg) => port.postMessage(msg));
    port.onDisconnect.addListener(() => relay.disconnect());
    relay.onDisconnect.addListener(() => port.disconnect());
  }).catch(() => {});
});

async function initialize(): Promise<void> {
  if (initialized) return;
  initialized = true;
  await settingsManager.load();
  await providers.initialize(settingsManager.getProviderConfig());
  await graph.load();
  await handoff.clearStale();
  logger.info("Rocket background initialized");
}

chrome.runtime.onInstalled.addListener(async (details) => {
  await initialize();
  if (details.reason === "install") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("onboarding.html") });
  }
  chrome.contextMenus.create({ id: "rocket-explain", title: "Rocket: Explain selection", contexts: ["selection"] });
  chrome.contextMenus.create({ id: "rocket-summarize", title: "Rocket: Summarize selection", contexts: ["selection"] });
  chrome.contextMenus.create({ id: "rocket-read-aloud", title: "Rocket: Read aloud", contexts: ["selection"] });
  chrome.contextMenus.create({ id: "rocket-hint", title: "Rocket: Give a hint", contexts: ["selection"] });
});

chrome.runtime.onStartup.addListener(() => {
  void initialize();
});

// Last-chance persistence when Chrome suspends the service worker.
chrome.runtime.onSuspend.addListener(() => {
  void graph.flushWrites();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  const selection = (info.selectionText || "").slice(0, 5000);
  const map: Record<string, string> = {
    "rocket-explain": "explain",
    "rocket-summarize": "summarize",
    "rocket-read-aloud": "read_aloud",
    "rocket-hint": "hint",
  };
  const action = map[info.menuItemId];
  if (action) {
    chrome.tabs.sendMessage(tab.id, { type: "companion.contextMenu", payload: { action, selection, url: info.pageUrl } }).catch(() => {});
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  switch (command) {
    case "toggle-companion":
      chrome.tabs.sendMessage(tab.id, { type: "companion.toggle" }).catch(() => {});
      break;
    case "toggle-voice":
      chrome.tabs.sendMessage(tab.id, { type: "voice.toggle" }).catch(() => {});
      break;
    case "open-dungeon":
      await chrome.tabs.create({ url: "chrome://newtab" });
      break;
    case "open-tablet":
      await tablet.open({ taskTabId: tab.id });
      tablet.startWatching(tab.id);
      break;
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  sessions.onTabClosed(tabId);
  graph.onTabClosed(tabId);
  trustedInput.onTabClosed(tabId);
});

chrome.tabs.onActivated.addListener((info) => {
  sessions.setActiveTab(info.tabId);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab.url?.startsWith("http")) {
    const session = sessions.getSession(tabId);
    if (session?.pendingLoop) {
      await sessions.resumePendingLoop(tabId);
    }
    await handoff.markArrived(tabId, "kid").catch(() => null);
  }
});

chrome.windows.onRemoved.addListener((windowId) => {
  tablet.onWindowRemoved(windowId);
});

chrome.idle.setDetectionInterval(30);
chrome.idle.onStateChanged.addListener((state) => {
  if (state === "idle") sessions.pauseProactiveAll();
  else if (state === "active") sessions.resumeProactiveAll();
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  void handleMessage(request, sender).then(sendResponse).catch((e) => {
    sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) });
  });
  return true;
});

async function handleMessage(request: { type: string; payload?: unknown }, sender: chrome.runtime.MessageSender): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  await initialize();
  const tabId = sender.tab?.id;
  const payload = (request.payload || {}) as Record<string, unknown>;

  switch (request.type) {
    case "agent.decide": {
      const input = payload.input as never;
      const data = await providers.decide(input);
      return { ok: true, data };
    }
    case "agent.intervene": {
      const data = await providers.intervene(payload.input as never);
      return { ok: true, data };
    }
    case "agent.continueDiagram": {
      const data = await providers.continueDiagram(payload.input as never, payload.current as never);
      return { ok: true, data };
    }
    case "steps.plan": {
      const data = await providers.plan(payload as never);
      return { ok: true, data };
    }
    case "steps.judge": {
      const data = await providers.judge(payload as never);
      return { ok: true, data };
    }
    case "extract.concepts": {
      const data = await providers.extractConcepts(payload as never);
      return { ok: true, data };
    }
    case "video.pickChapter": {
      const data = await providers.pickVideoChapter(payload as never);
      return { ok: true, data };
    }
    case "video.analyze": {
      const data = await providers.analyzeVideo(payload as never);
      return { ok: true, data };
    }
    case "video.transcript": {
      const data = await providers.getTranscript(payload.url as string);
      return { ok: true, data };
    }
    case "ink.judge": {
      const data = await providers.judgeInk(payload as never);
      return { ok: true, data };
    }
    case "notebook.read": {
      const data = await providers.readNotebook(payload as never);
      return { ok: true, data };
    }
    case "character.paint": {
      const data = await providers.nameCharacterRegions(payload as never);
      return { ok: true, data };
    }
    case "session.get": {
      const session = tabId ? sessions.getSession(tabId) : undefined;
      return { ok: true, data: session ? { ...session } : null };
    }
    case "session.update": {
      if (tabId) await sessions.updateSession(tabId, payload as never);
      return { ok: true };
    }
    case "session.addTurn": {
      if (tabId) await sessions.addTurn(tabId, payload.turn as never);
      return { ok: true };
    }
    case "session.recordAction": {
      if (tabId) await sessions.recordAction(tabId, payload.action as never, payload.result as never);
      return { ok: true };
    }
    case "session.startLoop": {
      if (tabId) await sessions.startPendingLoop(tabId, payload.goal as string, payload.maxSteps as number);
      return { ok: true };
    }
    case "session.clearLoop": {
      if (tabId) await sessions.clearPendingLoop(tabId);
      return { ok: true };
    }
    case "session.handoff": {
      if (tabId) await handoff.initiateHandoff(tabId, payload.toRole as never, payload.targetUrl as string);
      return { ok: true };
    }
    case "graph.get": {
      const data = await graph.getGraph();
      return { ok: true, data };
    }
    case "graph.recordEvent": {
      await graph.recordEvent(payload.event as never);
      return { ok: true };
    }
    case "graph.upsertConcept": {
      await graph.upsertConcept(payload.concept as never);
      return { ok: true };
    }
    case "dungeon.get": {
      const data = payload.dungeonId ? await graph.getDungeon(payload.dungeonId as string) : (await graph.getAllDungeons())[0];
      return { ok: true, data: data || null };
    }
    case "dungeon.list": {
      const data = await graph.getAllDungeons();
      return { ok: true, data };
    }
    case "dungeon.generate": {
      const data = await graph.generateDungeonFromGoals(payload.goals as string[]);
      return { ok: true, data };
    }
    case "dungeon.updateNode": {
      await graph.updateDungeonNode(payload.dungeonId as string, payload.nodeId as string, payload.updates as never);
      return { ok: true };
    }
    case "plan.get": {
      const data = await graph.getPlan(payload.key as string);
      return { ok: true, data: data || null };
    }
    case "plan.list": {
      const data = await graph.getAllPlans();
      return { ok: true, data };
    }
    case "plan.save": {
      await graph.savePlan(payload.plan as never);
      return { ok: true };
    }
    case "screenshot.capture": {
      const targetTab = (payload.tabId as number) || tabId;
      if (!targetTab) return { ok: false, error: "No tab" };
      const data = await screenshots.captureTab(targetTab, payload.options as never);
      return { ok: true, data };
    }
    case "trustedInput.execute": {
      if (!tabId) return { ok: false, error: "No tab" };
      const data = await trustedInput.execute(tabId, payload.request as never);
      return { ok: true, data };
    }
    case "tablet.open": {
      const data = await tablet.open({ taskTabId: tabId, useNotebook: !!payload.useNotebook });
      if (tabId) tablet.startWatching(tabId);
      return { ok: true, data };
    }
    case "tablet.close": {
      await tablet.close();
      return { ok: true };
    }
    case "settings.get": {
      return { ok: true, data: settingsManager.getSettings() };
    }
    case "settings.update": {
      await settingsManager.updateSettings(payload.settings as never);
      return { ok: true };
    }
    case "settings.getSecrets": {
      return { ok: true, data: settingsManager.getSecrets() };
    }
    case "settings.updateSecrets": {
      await settingsManager.updateSecrets(payload.secrets as never);
      await providers.initialize(settingsManager.getProviderConfig());
      return { ok: true };
    }
    case "export.data": {
      const data = await graph.exportAll(settingsManager.getSettings());
      return { ok: true, data };
    }
    case "import.data": {
      await graph.importAll(payload.data as never);
      return { ok: true };
    }
    case "voice.start":
    case "voice.stop":
    case "tts.speak":
    case "tts.interrupt": {
      await ensureOffscreen();
      const data = await chrome.runtime.sendMessage(request);
      return { ok: true, data };
    }
    case "health": {
      return { ok: true, data: { providers: providers.getMetrics(), llm: providers.getLLM().name } };
    }
    default:
      return { ok: false, error: `Unknown request type: ${request.type}` };
  }
}

void initialize();
