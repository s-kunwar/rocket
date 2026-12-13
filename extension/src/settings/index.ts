import type { UserSettings, ProviderConfig } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("settings");

export const DEFAULT_SETTINGS: UserSettings = {
  proactiveHelp: true,
  videoCompanion: "ask",
  spokenReplies: true,
  debugPanel: false,
  trustedInput: false,
  reducedMotion: "system",
  character: "default",
  voiceEnabled: true,
  voiceProvider: "deepgram",
  language: "en",
};

const SETTINGS_KEY = "rocket.settings";
const PROVIDER_KEY = "rocket.providerConfig";

export interface StoredProviderSecrets {
  llmApiKey: string;
  llmBaseUrl: string;
  llmModel: string;
  llmFallbackModels: string[];
  deepgramApiKey: string;
  elevenLabsApiKey: string;
  elevenLabsVoiceId: string;
  geminiApiKey: string;
  supadataApiKey: string;
}

export const DEFAULT_SECRETS: StoredProviderSecrets = {
  llmApiKey: "",
  llmBaseUrl: "https://openrouter.ai/api/v1",
  llmModel: "meta/muse-ember-1.1:free",
  llmFallbackModels: ["nvidia/nemotron-3.5-super-vl:free"],
  deepgramApiKey: "",
  elevenLabsApiKey: "",
  elevenLabsVoiceId: "",
  geminiApiKey: "",
  supadataApiKey: "",
};

export class SettingsManager {
  private settings: UserSettings = { ...DEFAULT_SETTINGS };
  private secrets: StoredProviderSecrets = { ...DEFAULT_SECRETS };
  private listeners = new Set<(s: UserSettings) => void>();

  async load(): Promise<void> {
    try {
      const data = await chrome.storage.local.get([SETTINGS_KEY, PROVIDER_KEY]);
      if (data[SETTINGS_KEY]) this.settings = { ...DEFAULT_SETTINGS, ...data[SETTINGS_KEY] };
      if (data[PROVIDER_KEY]) this.secrets = { ...DEFAULT_SECRETS, ...data[PROVIDER_KEY] };
      logger.info("Settings loaded");
    } catch (e) {
      logger.warn("Settings load failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  getSettings(): UserSettings {
    return { ...this.settings };
  }

  getSecrets(): StoredProviderSecrets {
    return { ...this.secrets };
  }

  async updateSettings(updates: Partial<UserSettings>): Promise<void> {
    this.settings = { ...this.settings, ...updates };
    await chrome.storage.local.set({ [SETTINGS_KEY]: this.settings });
    for (const fn of this.listeners) fn(this.getSettings());
  }

  async updateSecrets(updates: Partial<StoredProviderSecrets>): Promise<void> {
    this.secrets = { ...this.secrets, ...updates };
    await chrome.storage.local.set({ [PROVIDER_KEY]: this.secrets });
  }

  onChange(fn: (s: UserSettings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getProviderConfig(): ProviderConfig {
    const s = this.secrets;
    const isOpenRouter = /openrouter\.ai/i.test(s.llmBaseUrl);
    const model = s.llmModel || (isOpenRouter ? "meta/muse-ember-1.1:free" : "gpt-4o-mini");
    return {
      llm: {
        provider: s.llmApiKey ? "openai" : "mock",
        apiKey: s.llmApiKey,
        baseUrl: s.llmBaseUrl,
        model,
        fallbackModels: s.llmFallbackModels.filter((m) => m !== model),
        effort: model === "meta/muse-ember-1.1:free" ? "minimal" : "low",
        maxTokens: 2400,
        timeoutMs: 15000,
        maxRetries: 0,
      },
      stt: {
        provider: "deepgram",
        apiKey: s.deepgramApiKey,
        model: "flux-general-en",
        eagerEotThreshold: 0.4,
        timeoutMs: 30000,
      },
      tts: {
        provider: this.settings.voiceProvider === "elevenlabs" ? "elevenlabs" : "deepgram",
        apiKey: this.settings.voiceProvider === "elevenlabs" ? s.elevenLabsApiKey : s.deepgramApiKey,
        voiceId: s.elevenLabsVoiceId || undefined,
        modelId: "eleven_flash_v2_5",
        speed: 1,
        pitch: 1,
        expressivity: 0,
        timeoutMs: 30000,
      },
      vision: {
        provider: s.geminiApiKey ? "gemini" : "mock",
        apiKey: s.geminiApiKey,
        model: "gemini-3.8-flash",
        timeoutMs: 30000,
      },
      transcript: {
        provider: s.supadataApiKey ? "supadata" : "none",
        apiKey: s.supadataApiKey,
        timeoutMs: 30000,
      },
    };
  }
}
