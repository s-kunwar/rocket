import { log } from "@shared/logger";

const logger = log("offscreen");

let mediaStream: MediaStream | null = null;
let audioContext: AudioContext | null = null;
let workletNode: AudioWorkletNode | null = null;
let sttSocket: WebSocket | null = null;
let ttsSocket: WebSocket | null = null;
let playbackContext: AudioContext | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let port: chrome.runtime.Port | null = null;

async function startVoice(): Promise<void> {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    audioContext = new AudioContext({ sampleRate: 16000 });
    await audioContext.audioWorklet.addModule(chrome.runtime.getURL("pcm-worklet.js"));

    const source = audioContext.createMediaStreamSource(mediaStream);
    workletNode = new AudioWorkletNode(audioContext, "pcm-processor");
    source.connect(workletNode);

    const secretsRes = await chrome.runtime.sendMessage({ type: "settings.getSecrets" });
    const secrets = (secretsRes?.data || {}) as { deepgramApiKey?: string };
    const apiKey = secrets.deepgramApiKey || "";

    if (apiKey) {
      const url = "wss://api.deepgram.com/v2/listen?model=flux-general-en&encoding=linear16&sample_rate=16000&channels=1&interim_results=true&eot_threshold=0.4&eot_timeout=3000";
      sttSocket = new WebSocket(url, ["token", apiKey]);
      sttSocket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string);
          if (data.type === "Results" && data.channel?.alternatives?.[0]) {
            const alt = data.channel.alternatives[0];
            port?.postMessage({ type: "voice.transcript", text: alt.transcript || "", isFinal: !!data.is_final });
          } else if (data.type === "EndOfTurn") {
            const text = data.transcript || "";
            if (text) port?.postMessage({ type: "voice.transcript", text, isFinal: true });
          }
        } catch {}
      };
      sttSocket.onerror = () => port?.postMessage({ type: "voice.error", text: "Speech recognition connection error" });
    }

    workletNode.port.onmessage = (event) => {
      const pcm = event.data as Float32Array;
      if (sttSocket?.readyState === WebSocket.OPEN) {
        const int16 = new Int16Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) int16[i] = Math.max(-32768, Math.min(32767, Math.round((pcm[i] ?? 0) * 32767)));
        sttSocket.send(int16.buffer);
      }
      const level = pcm.reduce((a, v) => a + Math.abs(v), 0) / Math.max(1, pcm.length);
      port?.postMessage({ type: "voice.level", level: Math.min(1, level * 4) });
    };

    logger.info("Voice capture started");
  } catch (e) {
    logger.error("Voice start failed", { error: e instanceof Error ? e.message : String(e) });
    port?.postMessage({ type: "voice.error", text: "Microphone access denied or unavailable" });
  }
}

function stopVoice(): void {
  mediaStream?.getTracks().forEach((t) => t.stop());
  mediaStream = null;
  audioContext?.close().catch(() => {});
  audioContext = null;
  workletNode?.disconnect();
  workletNode = null;
  sttSocket?.close();
  sttSocket = null;
  stopPlayback();
}

function stopPlayback(): void {
  currentSource?.stop();
  currentSource = null;
  ttsSocket?.close();
  ttsSocket = null;
}

async function speak(text: string): Promise<void> {
  stopPlayback();
  if (!playbackContext) playbackContext = new AudioContext({ sampleRate: 24000 });
  await playbackContext.resume();

  const secretsRes = await chrome.runtime.sendMessage({ type: "settings.getSecrets" });
  const secrets = (secretsRes?.data || {}) as { deepgramApiKey?: string; elevenLabsApiKey?: string; elevenLabsVoiceId?: string };
  const settingsRes = await chrome.runtime.sendMessage({ type: "settings.get" });
  const settings = (settingsRes?.data || {}) as { voiceProvider?: string };

  const chunks: Float32Array[] = [];
  let started = false;

  const playChunk = (pcm: Float32Array) => {
    chunks.push(pcm);
    if (!started && chunks.length >= 2) {
      started = true;
      const total = chunks.reduce((a, c) => a + c.length, 0);
      const merged = new Float32Array(total);
      let off = 0;
      for (const c of chunks) { merged.set(c, off); off += c.length; }
      const buffer = playbackContext!.createBuffer(1, merged.length, 24000);
      buffer.copyToChannel(merged, 0);
      currentSource = playbackContext!.createBufferSource();
      currentSource.buffer = buffer;
      currentSource.connect(playbackContext!.destination);
      currentSource.onended = () => { currentSource = null; };
      currentSource.start();
    }
  };

  if (settings.voiceProvider === "elevenlabs" && secrets.elevenLabsApiKey && secrets.elevenLabsVoiceId) {
    try {
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${secrets.elevenLabsVoiceId}/stream?output_format=pcm_24000`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "xi-api-key": secrets.elevenLabsApiKey, Accept: "audio/pcm" },
        body: JSON.stringify({ text, model_id: "eleven_flash_v2_5", voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
      });
      if (res.ok && res.body) {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            const int16 = new Int16Array(value.buffer, value.byteOffset, value.byteLength / 2);
            const f32 = new Float32Array(int16.length);
            for (let i = 0; i < int16.length; i++) f32[i] = (int16[i] ?? 0) / 32768;
            playChunk(f32);
          }
        }
        return;
      }
    } catch (e) {
      logger.warn("ElevenLabs TTS failed, falling back to Deepgram", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  if (secrets.deepgramApiKey) {
    const url = "wss://api.deepgram.com/v1/speak?model=flux-rufus-en&encoding=linear16&sample_rate=24000&container=none";
    ttsSocket = new WebSocket(url, ["token", secrets.deepgramApiKey]);
    ttsSocket.onopen = () => {
      ttsSocket?.send(JSON.stringify({ type: "Speak", text }));
      ttsSocket?.send(JSON.stringify({ type: "Flush" }));
    };
    ttsSocket.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        const int16 = new Int16Array(event.data);
        const f32 = new Float32Array(int16.length);
        for (let i = 0; i < int16.length; i++) f32[i] = (int16[i] ?? 0) / 32768;
        playChunk(f32);
      }
    };
    return;
  }

  // Browser fallback
  const utter = new SpeechSynthesisUtterance(text);
  speechSynthesis.speak(utter);
}

chrome.runtime.onConnect.addListener((p) => {
  if (p.name !== "voice") return;
  port = p;
  p.onMessage.addListener((msg) => {
    if (msg.type === "voice.start") void startVoice();
    else if (msg.type === "voice.stop") stopVoice();
    else if (msg.type === "tts.speak") void speak(msg.text as string);
    else if (msg.type === "tts.interrupt") stopPlayback();
  });
  p.onDisconnect.addListener(() => {
    port = null;
  });
});

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === "voice.start") {
    void startVoice().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (request.type === "voice.stop") {
    stopVoice();
    sendResponse({ ok: true });
    return false;
  }
  if (request.type === "tts.speak") {
    void speak(request.payload?.text as string).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (request.type === "tts.interrupt") {
    stopPlayback();
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

logger.info("Offscreen voice document ready");
