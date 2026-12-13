import type { TTSProvider, TTSStream, TTSConfig } from "@shared/providers";
import { log } from "@shared/logger";

const logger = log("elevenlabs-tts");

export class ElevenLabsTTSProvider implements TTSProvider {
  readonly name = "elevenlabs-tts";

  async speak(text: string, config: TTSConfig & { apiKey?: string }): Promise<TTSStream> {
    const apiKey = (config as { apiKey?: string }).apiKey || "";
    const voiceId = config.voiceId || "";
    const modelId = config.modelId || "eleven_flash_v2_5";

    if (!apiKey) throw new Error("ELEVENLABS_API_KEY is not configured.");
    if (!voiceId) throw new Error("ELEVENLABS_VOICE_ID is not configured.");

    const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?output_format=pcm_24000`;
    const controller = new AbortController();

    const holder: {
      audioCb: ((pcm: Float32Array) => void) | null;
      endCb: (() => void) | null;
      errorCb: ((e: Error) => void) | null;
      closed: boolean;
    } = { audioCb: null, endCb: null, errorCb: null, closed: false };

    const streamPromise = (async () => {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "xi-api-key": apiKey,
            Accept: "audio/pcm",
          },
          body: JSON.stringify({
            text,
            model_id: modelId,
            voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: config.speed || 1 },
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`ElevenLabs TTS ${res.status}: ${await res.text().catch(() => "")}`);
        }

        const reader = res.body.getReader();
        while (!holder.closed) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            const int16 = new Int16Array(value.buffer, value.byteOffset, value.byteLength / 2);
            const float32 = new Float32Array(int16.length);
            for (let i = 0; i < int16.length; i++) float32[i] = (int16[i] ?? 0) / 32768;
            holder.audioCb?.(float32);
          }
        }
        if (!holder.closed) holder.endCb?.();
      } catch (e) {
        if (!holder.closed) holder.errorCb?.(e instanceof Error ? e : new Error(String(e)));
      }
    })();

    void streamPromise;

    return {
      onAudio(cb) { holder.audioCb = cb; },
      onEnd(cb) { holder.endCb = cb; },
      onError(cb) { holder.errorCb = cb; },
      interrupt() {
        holder.closed = true;
        controller.abort();
      },
      close() {
        holder.closed = true;
        controller.abort();
      },
    };
  }
}
