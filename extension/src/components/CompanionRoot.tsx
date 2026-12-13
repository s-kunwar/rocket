import React, { useState, useEffect, useRef, useCallback } from "react";
import { SpritePet, type PetState } from "./pet/SpritePet";
import { Board } from "./Board";
import type { DiagramPlan, CharacterManifest, ConversationTurn } from "@shared/types";

interface CompanionRootProps {
  manifest: CharacterManifest | null;
  petState: PetState;
  audioLevel: number;
  panelOpen: boolean;
  panelMinimized: boolean;
  conversation: ConversationTurn[];
  bubble: { text: string; buttons?: Array<{ label: string; action: string }> } | null;
  diagram: DiagramPlan | null;
  voiceState: string;
  status: string;
  onTogglePanel: () => void;
  onSend: (text: string) => void;
  onToggleVoice: () => void;
  onBubbleButton: (action: string) => void;
  onCloseDiagram: () => void;
  onDiagramNodeClick: (label: string) => void;
  onPetClick: () => void;
  reducedMotion: boolean;
}

export function CompanionRoot(props: CompanionRootProps) {
  const [input, setInput] = useState("");
  const [showMore, setShowMore] = useState<Record<number, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
    }
  }, [props.conversation]);

  useEffect(() => {
    if (props.panelOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [props.panelOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput("");
    props.onSend(text);
  };

  const lastAssistant = [...props.conversation].reverse().find((t) => t.role === "assistant");

  return (
    <div style={{ position: "relative", width: 360, fontFamily: "system-ui, sans-serif", pointerEvents: "none" }}>
      {/* Diagram board */}
      {props.diagram && (
        <div style={{ position: "absolute", bottom: 130, right: 0, width: 520, height: 420, pointerEvents: "auto", zIndex: 10 }}>
          <Board plan={props.diagram} onClose={props.onCloseDiagram} onNodeClick={(n) => props.onDiagramNodeClick(n.label)} />
        </div>
      )}

      {/* Bubble */}
      {props.bubble && (
        <div style={{
          position: "absolute", bottom: 110, right: 10, maxWidth: 280, pointerEvents: "auto",
          background: "#fff", border: "2px solid #111", borderRadius: 16, padding: "10px 14px",
          boxShadow: "0 4px 16px rgba(0,0,0,0.15)", fontSize: 14, lineHeight: 1.4,
        }}>
          <div>{props.bubble.text}</div>
          {props.bubble.buttons && props.bubble.buttons.length > 0 && (
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              {props.bubble.buttons.map((b) => (
                <button
                  key={b.action}
                  onClick={() => props.onBubbleButton(b.action)}
                  style={{ padding: "4px 12px", borderRadius: 999, border: "1px solid #111", background: "#fef3c7", cursor: "pointer", fontSize: 13, fontWeight: 600 }}
                >
                  {b.label}
                </button>
              ))}
            </div>
          )}
          <div style={{
            position: "absolute", bottom: -10, right: 30, width: 0, height: 0,
            borderLeft: "8px solid transparent", borderRight: "8px solid transparent", borderTop: "10px solid #111",
          }} />
        </div>
      )}

      {/* Panel */}
      {props.panelOpen && !props.panelMinimized && (
        <div style={{
          pointerEvents: "auto", background: "#fff", border: "2px solid #111", borderRadius: 16,
          boxShadow: "0 8px 32px rgba(0,0,0,0.2)", overflow: "hidden", marginBottom: 8,
          display: "flex", flexDirection: "column", height: 420,
        }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", background: "#fef3c7", borderBottom: "2px solid #111" }}>
            <span style={{ fontWeight: 700, fontSize: 14 }}>🐰 Rocket</span>
            <div style={{ display: "flex", gap: 4 }}>
              <button onClick={props.onToggleVoice} title="Toggle voice" style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #111", background: props.voiceState === "listening" ? "#86efac" : "#fff", cursor: "pointer", fontSize: 13 }}>
                🎤
              </button>
              <button onClick={props.onTogglePanel} style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #111", background: "#fff", cursor: "pointer", fontSize: 13 }}>✕</button>
            </div>
          </div>

          <div ref={messagesRef} style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            {props.conversation.length === 0 && (
              <div style={{ color: "#6b7280", fontSize: 13, textAlign: "center", padding: 20 }}>
                <p>Hi! I'm Rocket. Ask me anything about this page.</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", marginTop: 10 }}>
                  {["Summarize this page", "Find the sign-in button", "Give me a hint"].map((s) => (
                    <button key={s} onClick={() => props.onSend(s)} style={{ padding: "4px 10px", borderRadius: 999, border: "1px solid #d1d5db", background: "#f9fafb", cursor: "pointer", fontSize: 12 }}>{s}</button>
                  ))}
                </div>
              </div>
            )}
            {props.conversation.map((turn, i) => {
              const isLong = turn.text.length > 300;
              const expanded = showMore[i];
              const display = isLong && !expanded ? turn.text.slice(0, 300) + "…" : turn.text;
              return (
                <div key={i} style={{
                  alignSelf: turn.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "85%", padding: "8px 12px", borderRadius: 14, fontSize: 13, lineHeight: 1.45,
                  background: turn.role === "user" ? "#dbeafe" : "#f3f4f6",
                  border: "1px solid #e5e7eb",
                }}>
                  <div style={{ whiteSpace: "pre-wrap" }}>{display}</div>
                  {isLong && (
                    <button onClick={() => setShowMore((m) => ({ ...m, [i]: !expanded }))} style={{ marginTop: 4, fontSize: 12, color: "#2563eb", background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                      {expanded ? "Show less" : "More"}
                    </button>
                  )}
                </div>
              );
            })}
            {props.status && (
              <div style={{ fontSize: 12, color: "#6b7280", fontStyle: "italic", textAlign: "center" }}>{props.status}</div>
            )}
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", gap: 6, padding: 10, borderTop: "1px solid #e5e7eb" }}>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Rocket…"
              style={{ flex: 1, padding: "8px 12px", borderRadius: 999, border: "1px solid #d1d5db", fontSize: 14, outline: "none" }}
            />
            <button type="submit" style={{ padding: "8px 16px", borderRadius: 999, border: "none", background: "#111", color: "#fff", cursor: "pointer", fontWeight: 600, fontSize: 14 }}>
              Send
            </button>
          </form>
        </div>
      )}

      {/* Character */}
      <div style={{ display: "flex", justifyContent: "flex-end", pointerEvents: "auto" }}>
        <div style={{ position: "relative" }}>
          <SpritePet
            state={props.petState}
            manifest={props.manifest}
            size={96}
            audioLevel={props.audioLevel}
            reducedMotion={props.reducedMotion}
            onClick={props.onPetClick}
          />
          {props.voiceState === "listening" && (
            <div style={{ position: "absolute", top: 4, right: 4, width: 12, height: 12, borderRadius: "50%", background: "#22c55e", border: "2px solid #fff" }} />
          )}
        </div>
      </div>
    </div>
  );
}
