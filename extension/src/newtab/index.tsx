import React, { useState, useEffect, useRef, useCallback, Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { DungeonMap, DungeonNode, UserSettings, SparringSession } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("newtab");

class NewTabErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  override componentDidCatch(error: Error) {
    console.error("[Rocket NewTab] Render error:", error.message);
    logger.error("NewTab render crashed", { error: error.message });
  }
  override render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#111827", color: "#f9fafb", fontFamily: "system-ui, sans-serif", padding: 24 }}>
          <div style={{ maxWidth: 520, textAlign: "center" }}>
            <div style={{ fontSize: 48 }}>🐰💥</div>
            <h2>Rocket hit a snag on this page</h2>
            <p style={{ opacity: 0.8, lineHeight: 1.5 }}>{this.state.error.message}</p>
            <button onClick={() => this.setState({ error: null })} style={{ padding: "10px 22px", borderRadius: 999, border: "none", background: "#f59e0b", color: "#111", cursor: "pointer", fontWeight: 700 }}>Try again</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const NODE_COLORS: Record<DungeonNode["type"], string> = {
  review: "#4ade80",
  challenge: "#fbbf24",
  boss: "#f87171",
  bonus: "#60a5fa",
};

const STATUS_COLORS: Record<DungeonNode["status"], string> = {
  locked: "#9ca3af",
  available: "#22c55e",
  current: "#3b82f6",
  completed: "#10b981",
  mastered: "#8b5cf6",
};

function typeIcon(type: DungeonNode["type"]): string {
  switch (type) {
    case "review": return "📚";
    case "challenge": return "⚔️";
    case "boss": return "🐉";
    case "bonus": return "💎";
  }
}

function stars(d: number): string {
  return "★".repeat(Math.min(5, d)) + "☆".repeat(Math.max(0, 5 - d));
}

function DungeonNodeView({ node, isCurrent, onClick }: { node: DungeonNode; isCurrent: boolean; onClick: () => void }) {
  const [hover, setHover] = useState(false);
  const locked = node.status === "locked";
  const due = node.spacedRepetitionDue && node.spacedRepetitionDue < Date.now();
  const bestScore = node.bestScore ?? 0;
  const threshold = node.masteryThreshold ?? 0.8;
  return (
    <div
      onClick={locked ? undefined : onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={locked ? "Complete previous nodes to unlock" : `${node.title} — ${node.description}`}
      style={{
        position: "absolute",
        left: node.x,
        top: node.y,
        width: 170,
        padding: "10px 12px",
        borderRadius: 14,
        background: STATUS_COLORS[node.status] ?? "#6b7280",
        border: `3px solid ${NODE_COLORS[node.type] ?? "#9ca3af"}`,
        color: "#fff",
        cursor: locked ? "not-allowed" : "pointer",
        opacity: locked ? 0.55 : 1,
        transform: hover && !locked ? "scale(1.05)" : "scale(1)",
        boxShadow: isCurrent ? "0 0 24px rgba(59,130,246,0.6)" : "0 4px 12px rgba(0,0,0,0.25)",
        transition: "transform 0.15s ease, box-shadow 0.15s ease",
        userSelect: "none",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
        <span>{locked ? "🔒" : typeIcon(node.type)}</span>
        <span>{stars(node.difficulty ?? 1)}</span>
      </div>
      <div style={{ fontWeight: 700, fontSize: 14, margin: "4px 0", textShadow: "0 1px 2px rgba(0,0,0,0.4)" }}>{node.title}</div>
      <div style={{ height: 6, background: "rgba(255,255,255,0.35)", borderRadius: 999, overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${Math.min(100, (bestScore / Math.max(0.01, threshold)) * 100)}%`, background: "#fff" }} />
      </div>
      <div style={{ fontSize: 11, marginTop: 4, opacity: 0.9 }}>
        {Math.round(bestScore * 100)}% mastered
        {due && !locked ? " · 🔄 review due" : ""}
      </div>
    </div>
  );
}

function SparringPanel({ node, onClose, onComplete }: { node: DungeonNode; onClose: () => void; onComplete: (score: number) => void }) {
  const [messages, setMessages] = useState<Array<{ role: "bunny" | "you"; text: string }>>([
    { role: "bunny", text: `⚔️ Sparring arena! Defend your reasoning about "${node.title}". I'll push back — convince me.` },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [rounds, setRounds] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setMessages((m) => [...m, { role: "you", text }]);
    setBusy(true);
    const nextRounds = rounds + 1;
    setRounds(nextRounds);
    try {
      const res = await chrome.runtime.sendMessage({
        type: "agent.decide",
        payload: {
          input: {
            utterance: `Sparring challenge on "${node.title}". Student argues: "${text}". Round ${nextRounds}. Evaluate their reasoning, counter-argue if weak, and give a score 0-100 in your reply.`,
            goal: `Sparring: ${node.title}`,
            conversation: [],
            page: { url: "chrome://newtab", title: "Dungeon Sparring", headings: [node.title], text: node.description, elements: [], forms: [], dialogs: [], errors: [], successes: [], selection: "", viewport: { x: 0, y: 0, width: 800, height: 600 }, scroll: { x: 0, y: 0 }, isQuiz: true, isPdf: false, timestamp: Date.now() },
            recentActions: [],
            signals: { repeatedClicks: 0, disabledControlHits: 0, failedActions: 0, validationErrors: 0, incorrectAttempts: 0, timeOnProblem: 0, urlOscillation: 0, deadEnds: 0, hesitationMs: 0, level: "quiet" as const },
            learner: { concepts: [], misconceptions: [], diagnostics: { accuracy: 0, precision: 0, recallAfterTime: 0, retention: 0, curiosity: 0, interests: [], fadingConcepts: [], reviewNeeds: [], helpAcceptance: 0, independence: 0, resourceEfficacy: {} }, lastUpdated: Date.now() },
          },
        },
      });
      const reply = (res?.data?.say as string) || "Interesting. Tell me more — why does that follow?";
      setMessages((m) => [...m, { role: "bunny", text: reply }]);
      const scoreMatch = reply.match(/(\d{1,3})\s*(?:\/\s*100|%|points?)/i);
      const score = scoreMatch?.[1] ? Math.min(100, parseInt(scoreMatch[1], 10)) : nextRounds >= 3 ? 70 : 0;
      if (score >= 80 || nextRounds >= 4) {
        onComplete(score);
      }
    } catch (err) {
      logger.warn("Sparring evaluation failed", { error: err instanceof Error ? err.message : String(err) });
      setMessages((m) => [...m, { role: "bunny", text: "Hmm, my sparring partner (the API) is resting. Try again in a moment!" }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ position: "fixed", right: 20, bottom: 20, width: 380, maxHeight: "70vh", display: "flex", flexDirection: "column", background: "#111827", color: "#f9fafb", borderRadius: 16, border: "2px solid #f59e0b", boxShadow: "0 12px 40px rgba(0,0,0,0.5)", zIndex: 50, overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", background: "#1f2937" }}>
        <span style={{ fontWeight: 700 }}>⚔️ Sparring: {node.title}</span>
        <button onClick={onClose} style={{ background: "none", border: "none", color: "#f9fafb", cursor: "pointer", fontSize: 18 }}>✕</button>
      </div>
      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
        {messages.map((m, i) => (
          <div key={i} style={{ alignSelf: m.role === "you" ? "flex-end" : "flex-start", maxWidth: "85%", padding: "8px 12px", borderRadius: 12, fontSize: 13, lineHeight: 1.45, background: m.role === "you" ? "#2563eb" : "#374151" }}>
            <span style={{ marginRight: 6 }}>{m.role === "bunny" ? "🐰" : "🧑"}</span>
            {m.text}
          </div>
        ))}
        {busy && <div style={{ fontSize: 12, color: "#9ca3af", fontStyle: "italic" }}>Bunny is thinking of a counterargument…</div>}
      </div>
      <form onSubmit={(e) => void submit(e)} style={{ display: "flex", gap: 6, padding: 10, borderTop: "1px solid #374151" }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Defend your reasoning…" disabled={busy} style={{ flex: 1, padding: "8px 12px", borderRadius: 999, border: "1px solid #4b5563", background: "#1f2937", color: "#f9fafb", outline: "none" }} />
        <button type="submit" disabled={busy || !input.trim()} style={{ padding: "8px 16px", borderRadius: 999, border: "none", background: "#f59e0b", color: "#111", cursor: "pointer", fontWeight: 700 }}>Argue</button>
      </form>
    </div>
  );
}

function NewTabApp() {
  const [dungeon, setDungeon] = useState<DungeonMap | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [sparringNode, setSparringNode] = useState<DungeonNode | null>(null);
  const [showGoals, setShowGoals] = useState(false);
  const [goalsText, setGoalsText] = useState("");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const dragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const [clock, setClock] = useState(new Date());
  const [query, setQuery] = useState("");

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    try {
      const [d, s] = await Promise.all([
        chrome.runtime.sendMessage({ type: "dungeon.get", payload: {} }),
        chrome.runtime.sendMessage({ type: "settings.get" }),
      ]);
      if (d?.data) {
        const raw = d.data as DungeonMap;
        // Guard against legacy/malformed records crashing the map render.
        setDungeon({ ...raw, nodes: Array.isArray(raw.nodes) ? raw.nodes : [], connections: Array.isArray(raw.connections) ? raw.connections : [] });
      }
      if (s?.data) setSettings(s.data as UserSettings);
    } catch (e) {
      logger.warn("Newtab load failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function createDungeon() {
    const goals = goalsText.split("\n").map((g) => g.trim()).filter(Boolean);
    if (goals.length === 0) return;
    const res = await chrome.runtime.sendMessage({ type: "dungeon.generate", payload: { goals } });
    if (res?.data) {
      setDungeon(res.data as DungeonMap);
      setShowGoals(false);
      setGoalsText("");
    }
  }

  async function completeNode(node: DungeonNode, score: number) {
    if (!dungeon) return;
    const normalized = score / 100;
    const mastered = normalized >= node.masteryThreshold;
    const updatedNodes = dungeon.nodes.map((n) => {
      if (n.id === node.id) {
        return {
          ...n,
          attempts: n.attempts + 1,
          bestScore: Math.max(n.bestScore, normalized),
          status: mastered ? ("mastered" as const) : ("completed" as const),
          lastAttempt: Date.now(),
          spacedRepetitionDue: Date.now() + (mastered ? 21 : 3) * 24 * 60 * 60 * 1000,
        };
      }
      return n;
    });
    // Unlock next nodes whose prerequisites are now completed/mastered
    const doneIds = new Set(updatedNodes.filter((n) => n.status === "completed" || n.status === "mastered").map((n) => n.id));
    const finalNodes = updatedNodes.map((n) => {
      if (n.status === "locked" && n.prerequisites.every((p) => doneIds.has(p))) {
        return { ...n, status: "available" as const };
      }
      return n;
    });
    const next = finalNodes.find((n) => n.status === "available");
    const updated: DungeonMap = { ...dungeon, nodes: finalNodes, currentNodeId: next?.id, updatedAt: Date.now() };
    setDungeon(updated);
    // Persist every changed node (completion + unlocks), not just the battled one,
    // otherwise unlocked nodes revert to locked on reload.
    for (const n of finalNodes) {
      const orig = dungeon.nodes.find((o) => o.id === n.id);
      if (!orig || orig.status !== n.status || orig.attempts !== n.attempts || orig.bestScore !== n.bestScore) {
        await chrome.runtime.sendMessage({ type: "dungeon.updateNode", payload: { dungeonId: dungeon.id, nodeId: n.id, updates: { attempts: n.attempts, bestScore: n.bestScore, status: n.status, lastAttempt: n.lastAttempt, spacedRepetitionDue: n.spacedRepetitionDue } } });
      }
    }
    await chrome.runtime.sendMessage({ type: "graph.recordEvent", payload: { event: { type: mastered ? "step_completed" : "step_failed", stepId: node.id, timestamp: Date.now(), details: { conceptId: node.conceptId, evidence: `Sparring score ${score}` } } } });
    setSparringNode(null);
  }

  function handleNodeClick(node: DungeonNode) {
    if (node.type === "challenge" || node.type === "boss") {
      setSparringNode(node);
    } else {
      setSparringNode(node);
    }
  }

  const hour = clock.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const timeStr = clock.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dateStr = clock.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  const sky = hour < 6 ? "linear-gradient(180deg,#0f172a,#1e293b)" : hour < 12 ? "linear-gradient(180deg,#7dd3fc,#fef3c7)" : hour < 17 ? "linear-gradient(180deg,#38bdf8,#bae6fd)" : hour < 20 ? "linear-gradient(180deg,#fb923c,#fda4af)" : "linear-gradient(180deg,#0f172a,#312e81)";

  const completedCount = dungeon?.nodes.filter((n) => n.status === "completed" || n.status === "mastered").length || 0;
  const totalCount = dungeon?.nodes.length || 0;

  return (
    <div style={{ minHeight: "100vh", background: sky, fontFamily: "system-ui, sans-serif", color: "#fff", overflow: "hidden", position: "relative" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", padding: "20px 28px", position: "relative", zIndex: 5 }}>
        <div>
          <div style={{ fontSize: 42, fontWeight: 800, textShadow: "0 2px 12px rgba(0,0,0,0.35)" }}>{timeStr}</div>
          <div style={{ fontSize: 15, opacity: 0.9, textShadow: "0 1px 6px rgba(0,0,0,0.35)" }}>{greeting}, Explorer · {dateStr}</div>
        </div>
        <form
          onSubmit={(e) => { e.preventDefault(); if (query.trim()) window.location.href = `https://www.google.com/search?q=${encodeURIComponent(query.trim())}`; }}
          style={{ display: "flex", gap: 6 }}
        >
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the web…" style={{ padding: "8px 14px", borderRadius: 999, border: "none", outline: "none", width: 220, fontSize: 14, background: "rgba(255,255,255,0.92)", color: "#111" }} />
          <button type="submit" style={{ padding: "8px 14px", borderRadius: 999, border: "none", background: "rgba(17,24,39,0.85)", color: "#fff", cursor: "pointer", fontWeight: 600 }}>Search</button>
        </form>
      </header>

      {showGoals ? (
        <div style={{ maxWidth: 520, margin: "40px auto", background: "rgba(17,24,39,0.88)", borderRadius: 20, padding: 28, border: "2px solid rgba(255,255,255,0.25)", position: "relative", zIndex: 5 }}>
          <h2 style={{ marginTop: 0 }}>🏰 Forge your dungeon</h2>
          <p style={{ opacity: 0.85, lineHeight: 1.5 }}>Enter your learning goals, one per line. Rocket builds a progression map that revisits what you've studied with spaced repetition — and spars with you on the hard parts.</p>
          <textarea value={goalsText} onChange={(e) => setGoalsText(e.target.value)} placeholder={"Linear equations\nPhotosynthesis\nSpanish verb conjugation\nReact hooks"} rows={6} style={{ width: "100%", padding: 12, borderRadius: 12, border: "1px solid #4b5563", background: "#1f2937", color: "#fff", fontSize: 14, resize: "vertical", boxSizing: "border-box" }} />
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button onClick={() => setShowGoals(false)} style={{ flex: 1, padding: "10px 0", borderRadius: 999, border: "1px solid #9ca3af", background: "transparent", color: "#fff", cursor: "pointer", fontWeight: 600 }}>Cancel</button>
            <button onClick={() => void createDungeon()} disabled={!goalsText.trim()} style={{ flex: 1, padding: "10px 0", borderRadius: 999, border: "none", background: "#f59e0b", color: "#111", cursor: "pointer", fontWeight: 700 }}>Create dungeon</button>
          </div>
        </div>
      ) : dungeon ? (
        <div style={{ position: "relative", height: "calc(100vh - 180px)", overflow: "hidden" }}>
          <div style={{ position: "absolute", top: 8, left: 28, zIndex: 6, background: "rgba(17,24,39,0.75)", padding: "8px 14px", borderRadius: 999, fontSize: 13, fontWeight: 600 }}>
            🏰 {dungeon.name} · {completedCount}/{totalCount} cleared
          </div>
          <div
            style={{ position: "absolute", inset: 0, cursor: "grab", transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "0 0" }}
            onMouseDown={(e) => { if (e.target === e.currentTarget) { dragging.current = true; dragStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }; } }}
            onMouseMove={(e) => { if (dragging.current) setPan({ x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y }); }}
            onMouseUp={() => { dragging.current = false; }}
            onMouseLeave={() => { dragging.current = false; }}
            onWheel={(e) => { e.preventDefault(); setZoom((z) => Math.max(0.4, Math.min(2, z - e.deltaY * 0.001))); }}
          >
            <svg style={{ position: "absolute", top: 0, left: 0, width: 3000, height: 2000, pointerEvents: "none" }}>
              {dungeon.connections.map((c) => {
                const from = dungeon.nodes.find((n) => n.id === c.from);
                const to = dungeon.nodes.find((n) => n.id === c.to);
                if (!from || !to) return null;
                const x1 = from.x + 85, y1 = from.y + 45, x2 = to.x + 85, y2 = to.y + 45;
                return <path key={`${c.from}-${c.to}`} d={`M${x1},${y1} Q${(x1 + x2) / 2},${y1 - 60} ${x2},${y2}`} stroke={c.type === "shortcut" ? "#fbbf24" : "rgba(255,255,255,0.7)"} strokeWidth={c.type === "shortcut" ? 4 : 3} strokeDasharray={c.type === "branch" ? "6,6" : "none"} fill="none" style={{ filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.4))" }} />;
              })}
            </svg>
            {dungeon.nodes.map((node) => (
              <DungeonNodeView key={node.id} node={node} isCurrent={node.id === dungeon.currentNodeId} onClick={() => handleNodeClick(node)} />
            ))}
          </div>
          <div style={{ position: "absolute", bottom: 16, left: 28, fontSize: 12, opacity: 0.85, zIndex: 6, textShadow: "0 1px 4px rgba(0,0,0,0.5)" }}>
            Drag to pan · Scroll to zoom · Click a node to battle
          </div>
          <button onClick={() => setShowGoals(true)} style={{ position: "absolute", bottom: 16, right: 28, zIndex: 6, padding: "8px 16px", borderRadius: 999, border: "none", background: "rgba(17,24,39,0.85)", color: "#fff", cursor: "pointer", fontWeight: 600 }}>+ New dungeon</button>
        </div>
      ) : (
        <div style={{ textAlign: "center", marginTop: "12vh", position: "relative", zIndex: 5 }}>
          <div style={{ fontSize: 72 }}>🏰</div>
          <h2 style={{ textShadow: "0 2px 12px rgba(0,0,0,0.4)" }}>Welcome to Dungeon Mode</h2>
          <p style={{ maxWidth: 480, margin: "0 auto 20px", lineHeight: 1.6, textShadow: "0 1px 8px rgba(0,0,0,0.4)" }}>
            Every new tab becomes a fast active-recall battle. Rocket revisits concepts you've studied, targets your weak spots, and spars with you until fragile memory becomes mastery.
          </p>
          <button onClick={() => setShowGoals(true)} style={{ padding: "12px 28px", borderRadius: 999, border: "none", background: "#f59e0b", color: "#111", cursor: "pointer", fontWeight: 800, fontSize: 16, boxShadow: "0 8px 24px rgba(0,0,0,0.35)" }}>
            Forge your first dungeon
          </button>
        </div>
      )}

      {sparringNode && (
        <SparringPanel node={sparringNode} onClose={() => setSparringNode(null)} onComplete={(score) => void completeNode(sparringNode, score)} />
      )}

      <footer style={{ position: "absolute", bottom: 12, left: 0, right: 0, textAlign: "center", fontSize: 12, opacity: 0.85, zIndex: 5, textShadow: "0 1px 4px rgba(0,0,0,0.6)" }}>
        <span style={{ display: "inline-flex", gap: 14, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
          <span><kbd style={{ background: "rgba(255,255,255,0.18)", border: "1px solid rgba(255,255,255,0.35)", borderRadius: 4, padding: "1px 6px", fontFamily: "inherit" }}>Alt+Shift+P</kbd> Panel</span>
          <span><kbd style={{ background: "rgba(255,255,255,0.18)", border: "1px solid rgba(255,255,255,0.35)", borderRadius: 4, padding: "1px 6px", fontFamily: "inherit" }}>Alt+Shift+V</kbd> Voice</span>
          <span><kbd style={{ background: "rgba(255,255,255,0.18)", border: "1px solid rgba(255,255,255,0.35)", borderRadius: 4, padding: "1px 6px", fontFamily: "inherit" }}>Alt+Shift+D</kbd> Dungeon</span>
          <span><kbd style={{ background: "rgba(255,255,255,0.18)", border: "1px solid rgba(255,255,255,0.35)", borderRadius: 4, padding: "1px 6px", fontFamily: "inherit" }}>Alt+Shift+T</kbd> Tablet</span>
        </span>
      </footer>
    </div>
  );
}

const container = document.getElementById("root");
if (container) createRoot(container).render(
  <NewTabErrorBoundary>
    <NewTabApp />
  </NewTabErrorBoundary>
);
