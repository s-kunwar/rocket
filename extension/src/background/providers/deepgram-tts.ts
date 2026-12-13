import type { TTSProvider, TTSStream, TTSConfig } from "@shared/providers";
import { log } from "@shared/logger";

const logger = log("deepgram-tts");

export class DeepgramTTSProvider implements TTSProvider {
  readonly name = "deepgram-tts";

  async speak(text: string, config: TTSConfig & { apiKey?: string; model?: string }): Promise<TTSStream> {
    const apiKey = (config as { apiKey?: string }).apiKey || "";
    const model = (config as { model?: string }).model || "flux-rufus-en";
    const url = `wss://api.deepgram.com/v1/speak?model=${encodeURIComponent(model)}&encoding=linear16&sample_rate=24000&container=none&speed=${config.speed || 1}&pitch=${config.pitch || 1}&expressivity=${config.expressivity || 0}`;

    const ws = new WebSocket(url, ["token", apiKey]);
    let audioCb: ((pcm: Float32Array) => void) | null = null;
    let endCb: (() => void) | null = null;
    let errorCb: ((e: Error) => void) | null = null;
    let closed = false;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "Speak", text }));
      ws.send(JSON.stringify({ type: "Flush" }));
    };

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        const int16 = new Int16Array(event.data);
        const float32 = new Float32Array(int16.length);
        for (let i = 0; i < int16.length; i++) float32[i] = (int16[i] ?? 0) / 32768;
        audioCb?.(float32);
      } else if (typeof event.data === "string") {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "Flushed") {
            endCb?.();
          }
        } catch {}
      }
    };

    ws.onerror = () => {
      if (!closed) errorCb?.(new Error("Deepgram TTS connection error"));
    };

    ws.onclose = () => {
      if (!closed) endCb?.();
    };

    return {
      onAudio(cb) { audioCb = cb; },
      onEnd(cb) { endCb = cb; },
      onError(cb) { errorCb = cb; },
      interrupt() {
        closed = true;
        try {
          ws.send(JSON.stringify({ type: "Clear" }));
          ws.close();
        } catch {}
      },
      close() {
        closed = true;
        try { ws.close(); } catch {}
      },
    };
  }
}
