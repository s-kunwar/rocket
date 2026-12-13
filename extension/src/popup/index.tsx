import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import type { UserSettings } from "@shared/types";
import type { StoredProviderSecrets } from "../settings";
import { DEFAULT_SETTINGS, DEFAULT_SECRETS } from "../settings";

function PopupApp() {
  const [settings, setSettings] = useState<UserSettings>({ ...DEFAULT_SETTINGS });
  const [secrets, setSecrets] = useState<StoredProviderSecrets>({ ...DEFAULT_SECRETS });
  const [health, setHealth] = useState<{ llm?: string } | null>(null);
  const [tab, setTab] = useState<"status" | "keys">("status");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    try {
      const [s, sec, h] = await Promise.all([
        chrome.runtime.sendMessage({ type: "settings.get" }),
        chrome.runtime.sendMessage({ type: "settings.getSecrets" }),
        chrome.runtime.sendMessage({ type: "health" }),
      ]);
      if (s?.data) setSettings({ ...DEFAULT_SETTINGS, ...s.data });
      if (sec?.data) setSecrets({ ...DEFAULT_SECRETS, ...sec.data });
      if (h?.data) setHealth(h.data);
    } catch {}
  }

  async function saveSettings(updates: Partial<UserSettings>) {
    const next = { ...settings, ...updates };
    setSettings(next);
    await chrome.runtime.sendMessage({ type: "settings.update", payload: { settings: next } });
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.id) chrome.tabs.sendMessage(active.id, { type: "settings.update", payload: next }).catch(() => {});
  }

  async function saveSecrets() {
    await chrome.runtime.sendMessage({ type: "settings.updateSecrets", payload: { secrets } });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    await load();
  }

  async function exportData() {
    const res = await chrome.runtime.sendMessage({ type: "export.data" });
    if (res?.ok && res.data) {
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rocket-progress-${new Date().toISOString().split("T")[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }

  async function importData(file: File) {
    const text = await file.text();
    const data = JSON.parse(text);
    await chrome.runtime.sendMessage({ type: "import.data", payload: { data } });
    await load();
  }

  const toggle = (key: keyof UserSettings) => (e: React.ChangeEvent<HTMLInputElement>) => {
    void saveSettings({ [key]: e.target.checked } as Partial<UserSettings>);
  };

  return (
    <div style={{ width: 340, fontFamily: "system-ui, sans-serif", padding: 16, fontSize: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 28 }}>🐰</span>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>Rocket</div>
          <div style={{ fontSize: 12, color: "#6b7280" }}>{health?.llm ? `LLM: ${health.llm}` : "Checking…"}</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
        <button onClick={() => setTab("status")} style={{ flex: 1, padding: "6px 0", borderRadius: 8, border: "1px solid #111", background: tab === "status" ? "#111" : "#fff", color: tab === "status" ? "#fff" : "#111", cursor: "pointer", fontWeight: 600 }}>Status</button>
        <button onClick={() => setTab("keys")} style={{ flex: 1, padding: "6px 0", borderRadius: 8, border: "1px solid #111", background: tab === "keys" ? "#111" : "#fff", color: tab === "keys" ? "#fff" : "#111", cursor: "pointer", fontWeight: 600 }}>API Keys</button>
      </div>

      {tab === "status" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Proactive help</span>
            <input type="checkbox" checked={settings.proactiveHelp} onChange={toggle("proactiveHelp")} />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Spoken replies</span>
            <input type="checkbox" checked={settings.spokenReplies} onChange={toggle("spokenReplies")} />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Voice enabled</span>
            <input type="checkbox" checked={settings.voiceEnabled} onChange={toggle("voiceEnabled")} />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Trusted input (CDP)</span>
            <input type="checkbox" checked={settings.trustedInput} onChange={toggle("trustedInput")} />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Debug panel</span>
            <input type="checkbox" checked={settings.debugPanel} onChange={toggle("debugPanel")} />
          </label>
          <div>
            <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>Video companion</div>
            <select value={settings.videoCompanion} onChange={(e) => void saveSettings({ videoCompanion: e.target.value as UserSettings["videoCompanion"] })} style={{ width: "100%", padding: 6, borderRadius: 6, border: "1px solid #d1d5db" }}>
              <option value="ask">Ask first</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </div>
          <div>
            <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>Voice provider</div>
            <select value={settings.voiceProvider} onChange={(e) => void saveSettings({ voiceProvider: e.target.value as UserSettings["voiceProvider"] })} style={{ width: "100%", padding: 6, borderRadius: 6, border: "1px solid #d1d5db" }}>
              <option value="deepgram">Deepgram</option>
              <option value="elevenlabs">ElevenLabs</option>
            </select>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
            <button onClick={() => void exportData()} style={{ flex: 1, padding: "8px 0", borderRadius: 8, border: "1px solid #111", background: "#fff", cursor: "pointer", fontWeight: 600 }}>Export progress</button>
            <label style={{ flex: 1, padding: "8px 0", borderRadius: 8, border: "1px solid #111", background: "#fff", cursor: "pointer", fontWeight: 600, textAlign: "center" }}>
              Import
              <input type="file" accept="application/json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void importData(f); }} />
            </label>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => chrome.runtime.openOptionsPage()} style={{ flex: 1, padding: "8px 0", borderRadius: 8, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}>Setup</button>
            <button onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL("parent.html") })} style={{ flex: 1, padding: "8px 0", borderRadius: 8, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}>Parent view</button>
            <button onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL("become.html") })} style={{ flex: 1, padding: "8px 0", borderRadius: 8, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer" }}>Make character</button>
          </div>
          <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 4 }}>
            Alt+Shift+P panel · Alt+Shift+V voice · Alt+Shift+D dungeon · Alt+Shift+T tablet · Alt+Shift+N notebook
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <p style={{ fontSize: 12, color: "#6b7280", margin: 0 }}>Keys are stored only in this browser's extension storage and never sent to webpages.</p>
          {([
            ["llmApiKey", "LLM API key (OpenRouter/OpenAI)"],
            ["llmBaseUrl", "LLM base URL"],
            ["llmModel", "LLM model"],
            ["deepgramApiKey", "Deepgram API key"],
            ["elevenLabsApiKey", "ElevenLabs API key"],
            ["elevenLabsVoiceId", "ElevenLabs voice ID"],
            ["geminiApiKey", "Gemini API key"],
            ["supadataApiKey", "Supadata API key"],
          ] as Array<[keyof StoredProviderSecrets, string]>).map(([key, label]) => (
            <label key={key} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontSize: 12, color: "#374151" }}>{label}</span>
              <input
                type={key.includes("ApiKey") ? "password" : "text"}
                value={String(secrets[key] ?? "")}
                onChange={(e) => setSecrets((s) => ({ ...s, [key]: e.target.value }))}
                style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #d1d5db", fontSize: 13 }}
              />
            </label>
          ))}
          <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 12, color: "#374151" }}>Fallback models (comma separated)</span>
            <input
              type="text"
              value={secrets.llmFallbackModels.join(", ")}
              onChange={(e) => setSecrets((s) => ({ ...s, llmFallbackModels: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) }))}
              style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #d1d5db", fontSize: 13 }}
            />
          </label>
          <button onClick={() => void saveSecrets()} style={{ padding: "8px 0", borderRadius: 8, border: "none", background: "#111", color: "#fff", cursor: "pointer", fontWeight: 600 }}>
            {saved ? "Saved ✓" : "Save keys"}
          </button>
        </div>
      )}
    </div>
  );
}

const container = document.getElementById("root");
if (container) createRoot(container).render(<PopupApp />);
