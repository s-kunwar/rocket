import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import type { StoredProviderSecrets } from "../settings";
import { DEFAULT_SECRETS } from "../settings";

function OnboardingApp() {
  const [step, setStep] = useState(0);
  const [secrets, setSecrets] = useState<StoredProviderSecrets>({ ...DEFAULT_SECRETS });
  const [micStatus, setMicStatus] = useState("");

  async function requestMic() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicStatus("Microphone ready ✓");
    } catch {
      setMicStatus("Microphone skipped — you can still type to Rocket.");
    }
  }

  async function saveAndFinish() {
    await chrome.runtime.sendMessage({ type: "settings.updateSecrets", payload: { secrets } });
    setStep(3);
  }

  return (
    <div style={{ maxWidth: 560, margin: "40px auto", fontFamily: "system-ui, sans-serif", padding: 24 }}>
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        <div style={{ fontSize: 64 }}>🐰</div>
        <h1 style={{ margin: "8px 0 4px" }}>Meet Rocket</h1>
        <p style={{ color: "#6b7280", margin: 0 }}>Your learning companion that lives in the corner of every page.</p>
      </div>

      {step === 0 && (
        <div>
          <h2>What Rocket does</h2>
          <ul style={{ lineHeight: 1.8 }}>
            <li>Sees the page you're on and points at things</li>
            <li>Talks and listens by voice</li>
            <li>Notices when you're stuck and offers hints — never answers for you</li>
            <li>Turns every new tab into a Dungeon Mode spaced-repetition adventure</li>
          </ul>
          <button onClick={() => setStep(1)} style={{ padding: "10px 20px", borderRadius: 999, border: "none", background: "#111", color: "#fff", cursor: "pointer", fontWeight: 600 }}>Continue</button>
        </div>
      )}

      {step === 1 && (
        <div>
          <h2>Microphone (optional)</h2>
          <p style={{ color: "#374151" }}>Rocket can talk and listen. Audio is streamed to your chosen speech provider and never stored. You can skip this and type instead.</p>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => void requestMic()} style={{ padding: "10px 20px", borderRadius: 999, border: "1px solid #111", background: "#fff", cursor: "pointer", fontWeight: 600 }}>Enable microphone</button>
            <button onClick={() => setStep(2)} style={{ padding: "10px 20px", borderRadius: 999, border: "none", background: "#111", color: "#fff", cursor: "pointer", fontWeight: 600 }}>Continue</button>
          </div>
          {micStatus && <p style={{ color: "#059669", marginTop: 12 }}>{micStatus}</p>}
        </div>
      )}

      {step === 2 && (
        <div>
          <h2>Add your API keys (optional)</h2>
          <p style={{ color: "#374151" }}>Rocket works offline with a built-in brain. Add free keys to unlock live AI, voice, and vision. Keys stay in this browser only.</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, margin: "16px 0" }}>
            {([
              ["llmApiKey", "LLM API key (OpenRouter free tier works)"],
              ["deepgramApiKey", "Deepgram API key (voice)"],
              ["geminiApiKey", "Gemini API key (tablet/notebook vision)"],
              ["supadataApiKey", "Supadata API key (YouTube transcripts)"],
            ] as Array<[keyof StoredProviderSecrets, string]>).map(([key, label]) => (
              <label key={key} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 13, color: "#374151" }}>{label}</span>
                <input type="password" value={String(secrets[key] ?? "")} onChange={(e) => setSecrets((s) => ({ ...s, [key]: e.target.value }))} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #d1d5db" }} />
              </label>
            ))}
          </div>
          <button onClick={() => void saveAndFinish()} style={{ padding: "10px 20px", borderRadius: 999, border: "none", background: "#111", color: "#fff", cursor: "pointer", fontWeight: 600 }}>Finish setup</button>
        </div>
      )}

      {step === 3 && (
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 48 }}>🎉</div>
          <h2>You're all set!</h2>
          <p style={{ color: "#374151" }}>Open any page and Rocket will be in the bottom-right corner. Press <kbd>Alt+Shift+P</kbd> to open the panel, <kbd>Alt+Shift+V</kbd> for voice.</p>
          <button onClick={() => chrome.tabs.create({ url: "chrome://newtab" })} style={{ padding: "10px 20px", borderRadius: 999, border: "none", background: "#111", color: "#fff", cursor: "pointer", fontWeight: 600 }}>Open a new tab</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 6, justifyContent: "center", marginTop: 32 }}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={{ width: 8, height: 8, borderRadius: "50%", background: i === step ? "#111" : "#d1d5db" }} />
        ))}
      </div>
    </div>
  );
}

const container = document.getElementById("root");
if (container) createRoot(container).render(<OnboardingApp />);
