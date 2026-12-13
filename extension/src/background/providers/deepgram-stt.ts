import type { STTProvider, STTSession, STTTranscript } from "@shared/providers";
import { log } from "@shared/logger";

const logger = log("deepgram-stt");

export class DeepgramSTTProvider implements STTProvider {
  readonly name = "deepgram-stt";

  async connect(config: { apiKey: string; model: string; eagerEotThreshold: number }): Promise<STTSession> {
    const model = config.model || "flux-general-en";
    const isFlux = model.startsWith("flux");
    const url = isFlux
      ? `wss://api.deepgram.com/v2/listen?model=${encodeURIComponent(model)}&encoding=linear16&sample_rate=16000&channels=1&interim_results=true&eot_threshold=${config.eagerEotThreshold || 0.4}&eot_timeout=3000`
      : `wss://api.deepgram.com/v1/listen?model=${encodeURIComponent(model)}&encoding=linear16&sample_rate=16000&channels=1&interim_results=true&smart_format=true&punctuate=true`;

    const ws = new WebSocket(url, ["token", config.apiKey]);
    let transcriptCb: ((t: STTTranscript) => void) | null = null;
    let errorCb: ((e: Error) => void) | null = null;
    let closed = false;

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data as string);
        if (data.type === "Results" && data.channel?.alternatives?.[0]) {
          const alt = data.channel.alternatives[0];
          const isFinal = !!data.is_final;
          transcriptCb?.({
            text: alt.transcript || "",
            isFinal,
            confidence: alt.confidence || 0,
            startTime: data.start || 0,
            endTime: data.duration || 0,
          });
        } else if (data.type === "EndOfTurn" || data.type === "TurnInfo") {
          const text = data.transcript || data.channel?.alternatives?.[0]?.transcript || "";
          if (text) {
            transcriptCb?.({ text, isFinal: true, confidence: 1, startTime: 0, endTime: 0 });
          }
        }
      } catch (e) {
        logger.warn("STT message parse failed", { error: e instanceof Error ? e.message : String(e) });
      }
    };

    ws.onerror = () => {
      if (!closed) errorCb?.(new Error("Deepgram STT connection error"));
    };

    ws.onclose = () => {
      if (!closed) errorCb?.(new Error("Deepgram STT connection closed"));
    };

    return {
      sendAudio(pcm: Float32Array) {
        if (ws.readyState !== WebSocket.OPEN) return;
        const int16 = new Int16Array(pcm.length);
        for (let i = 0; i < pcm.length; i++) {
          int16[i] = Math.max(-32768, Math.min(32767, Math.round((pcm[i] ?? 0) * 32767)));
        }
        ws.send(int16.buffer);
      },
      onTranscript(cb) { transcriptCb = cb; },
      onError(cb) { errorCb = cb; },
      close() {
        closed = true;
        try { ws.close(); } catch {}
      },
    };
  }
}
