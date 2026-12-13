import type { UserSettings } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("voice-controller");

export type VoiceState = "idle" | "listening" | "speaking" | "processing" | "error";

export class VoiceController {
  private state: VoiceState = "idle";
  private enabled = false;
  private port: chrome.runtime.Port | null = null;
  private recentSpeech: string[] = [];
  private speakingText = "";
  private levelDecay: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private onTranscript: (text: string, isFinal: boolean) => void,
    private onStateChange: (state: VoiceState, level: number) => void,
    private onStatus: (status: string) => void
  ) {}

  async start(): Promise<void> {
    if (this.enabled) return;
    this.enabled = true;
    this.setState("listening", 0);
    try {
      await chrome.runtime.sendMessage({ type: "voice.start" });
      this.port = chrome.runtime.connect({ name: "voice" });
      this.port.onMessage.addListener((msg) => this.handlePortMessage(msg));
      this.port.onDisconnect.addListener(() => {
        if (this.enabled) {
          this.onStatus("Voice disconnected. You can still type to me.");
          this.setState("idle", 0);
        }
      });
      logger.info("Voice started");
    } catch (e) {
      logger.warn("Voice start failed", { error: e instanceof Error ? e.message : String(e) });
      this.onStatus("Voice is having trouble connecting. You can still type to me.");
      this.setState("error", 0);
      this.enabled = false;
    }
  }

  stop(): void {
    this.enabled = false;
    this.port?.disconnect();
    this.port = null;
    chrome.runtime.sendMessage({ type: "voice.stop" }).catch(() => {});
    this.setState("idle", 0);
  }

  toggle(): void {
    if (this.enabled) this.stop();
    else void this.start();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getState(): VoiceState {
    return this.state;
  }

  async speak(text: string): Promise<void> {
    this.speakingText = text;
    this.recentSpeech.push(text);
    if (this.recentSpeech.length > 5) this.recentSpeech.shift();
    this.setState("speaking", 0.5);
    try {
      await chrome.runtime.sendMessage({ type: "tts.speak", payload: { text } });
    } catch (e) {
      logger.warn("TTS speak failed, falling back to browser speech", { error: e instanceof Error ? e.message : String(e) });
      const utter = new SpeechSynthesisUtterance(text);
      utter.onend = () => this.setState("listening", 0);
      speechSynthesis.speak(utter);
    }
  }

  interrupt(): void {
    speechSynthesis.cancel();
    chrome.runtime.sendMessage({ type: "tts.interrupt" }).catch(() => {});
    if (this.enabled) this.setState("listening", 0);
  }

  updateSettings(_settings: UserSettings): void {}

  private handlePortMessage(msg: { type: string; text?: string; level?: number; isFinal?: boolean }): void {
    if (msg.type === "voice.transcript" && msg.text) {
      if (this.isEcho(msg.text)) return;
      if (msg.isFinal) {
        const lower = msg.text.toLowerCase().trim();
        if (["stop", "wait", "hold on", "stop talking"].includes(lower)) {
          this.interrupt();
          return;
        }
        this.setState("processing", 0);
      }
      this.onTranscript(msg.text, !!msg.isFinal);
    } else if (msg.type === "voice.level") {
      this.setState(this.state, msg.level || 0);
      if (this.levelDecay) clearTimeout(this.levelDecay);
      this.levelDecay = setTimeout(() => this.setState(this.state, 0), 250);
    } else if (msg.type === "voice.error") {
      this.onStatus(msg.text || "Voice error");
      this.setState("error", 0);
    }
  }

  private isEcho(text: string): boolean {
    const t = text.toLowerCase().trim();
    if (!t) return true;
    return this.recentSpeech.some((s) => s.toLowerCase().includes(t) || t.includes(s.toLowerCase().slice(0, 30)));
  }

  private setState(state: VoiceState, level: number): void {
    this.state = state;
    this.onStateChange(state, level);
  }
}
