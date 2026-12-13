import React, { useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import type { CustomCharacter } from "@shared/types";

function BecomeApp() {
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraOn, setCameraOn] = useState(false);

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraOn(true);
      }
    } catch {
      setStatus("Camera unavailable — upload a photo instead.");
    }
  }

  function stopCamera() {
    const stream = videoRef.current?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((t) => t.stop());
    setCameraOn(false);
  }

  function capturePhoto(): string | null {
    const video = videoRef.current;
    if (!video) return null;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 320;
    canvas.height = video.videoHeight || 320;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }

  async function processImage(dataUrl: string) {
    setBusy(true);
    setStatus("Pixelizing your character…");
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Image load failed"));
        img.src = dataUrl;
      });

      const size = 128;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.imageSmoothingEnabled = false;
      const scale = Math.min(size / img.width, size / img.height);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);

      const pixelData = ctx.getImageData(0, 0, size, size);
      const regions = new Map<string, { id: number; size: number; color: string }>();
      let nextId = 1;
      const quantized = new Uint8ClampedArray(pixelData.data.length);
      for (let i = 0; i < pixelData.data.length; i += 4) {
        const r = Math.round((pixelData.data[i] ?? 0) / 32) * 32;
        const g = Math.round((pixelData.data[i + 1] ?? 0) / 32) * 32;
        const b = Math.round((pixelData.data[i + 2] ?? 0) / 32) * 32;
        const a = pixelData.data[i + 3] ?? 255;
        quantized[i] = r; quantized[i + 1] = g; quantized[i + 2] = b; quantized[i + 3] = a;
        const key = `${r},${g},${b},${a}`;
        const existing = regions.get(key);
        if (existing) existing.size++;
        else regions.set(key, { id: nextId++, size: 1, color: `rgb(${r},${g},${b})` });
      }
      ctx.putImageData(new ImageData(quantized, size, size), 0, 0);
      const pixelUrl = canvas.toDataURL("image/png");
      setPreview(pixelUrl);

      const regionList = [...regions.values()].slice(0, 60).map((r) => ({ id: r.id, size: r.size }));
      setStatus("Asking AI to name the regions…");
      const res = await chrome.runtime.sendMessage({
        type: "character.paint",
        payload: { numbered: pixelUrl, regions: regionList, photo: dataUrl },
      });
      const names = (res?.data || {}) as Record<number, { name: string; color: string }>;

      const character: CustomCharacter = {
        manifest: {
          name: "custom",
          frameWidth: size,
          frameHeight: size,
          states: [
            { name: "idle", frames: 1, frameDuration: 200, loop: true, transitions: [] },
            { name: "listening", frames: 1, frameDuration: 200, loop: true, transitions: [] },
            { name: "thinking", frames: 1, frameDuration: 200, loop: true, transitions: [] },
            { name: "speaking", frames: 1, frameDuration: 200, loop: true, transitions: [] },
          ],
        },
        strips: { idle: pixelUrl, listening: pixelUrl, thinking: pixelUrl, speaking: pixelUrl },
        createdAt: Date.now(),
      };
      void names;
      await chrome.storage.local.set({ "rocket.customCharacter": character });
      await chrome.runtime.sendMessage({ type: "settings.update", payload: { settings: { character: "custom" } } });
      setStatus("Your character is ready! Rocket will use it on every page. 🎉");
    } catch (e) {
      setStatus(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => void processImage(reader.result as string);
    reader.readAsDataURL(file);
  }

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: 28, fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
      <h1>✨ Become Rocket</h1>
      <p style={{ color: "#374151" }}>Turn a photo or drawing into your own pixel companion. Rocket pixelizes it locally, then (optionally) asks AI to name its colors.</p>

      <video ref={videoRef} playsInline muted style={{ width: 320, height: 240, objectFit: "cover", borderRadius: 16, background: "#111", display: cameraOn ? "block" : "none", margin: "16px auto" }} />

      <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", margin: "16px 0" }}>
        {!cameraOn ? (
          <button onClick={() => void startCamera()} style={{ padding: "10px 20px", borderRadius: 999, border: "1px solid #111", background: "#fff", cursor: "pointer", fontWeight: 600 }}>📷 Use camera</button>
        ) : (
          <>
            <button onClick={() => { const p = capturePhoto(); if (p) void processImage(p); stopCamera(); }} style={{ padding: "10px 20px", borderRadius: 999, border: "none", background: "#111", color: "#fff", cursor: "pointer", fontWeight: 600 }}>Capture</button>
            <button onClick={stopCamera} style={{ padding: "10px 20px", borderRadius: 999, border: "1px solid #d1d5db", background: "#fff", cursor: "pointer" }}>Cancel</button>
          </>
        )}
        <button onClick={() => fileRef.current?.click()} style={{ padding: "10px 20px", borderRadius: 999, border: "1px solid #111", background: "#fff", cursor: "pointer", fontWeight: 600 }}>🖼️ Upload photo/drawing</button>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f); }} />
      </div>

      {preview && (
        <div style={{ margin: "16px 0" }}>
          <img src={preview} alt="Your pixel character" style={{ width: 192, height: 192, imageRendering: "pixelated", borderRadius: 12, border: "2px solid #111" }} />
        </div>
      )}

      {busy && <p style={{ color: "#6b7280" }}>Working…</p>}
      {status && <p style={{ color: "#059669", fontWeight: 600 }}>{status}</p>}
    </div>
  );
}

const container = document.getElementById("root");
if (container) createRoot(container).render(<BecomeApp />);
