import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import type { LearnerState, DungeonMap, Plan } from "@shared/types";

function ParentApp() {
  const [learner, setLearner] = useState<LearnerState | null>(null);
  const [dungeons, setDungeons] = useState<DungeonMap[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    try {
      const [g, d, p] = await Promise.all([
        chrome.runtime.sendMessage({ type: "graph.get" }),
        chrome.runtime.sendMessage({ type: "dungeon.list" }),
        chrome.runtime.sendMessage({ type: "plan.list" }),
      ]);
      if (g?.data) setLearner(g.data as LearnerState);
      if (d?.data) setDungeons(d.data as DungeonMap[]);
      if (p?.data) setPlans(p.data as Plan[]);
    } catch {} finally {
      setLoading(false);
    }
  }

  if (loading) return <div style={{ padding: 32, fontFamily: "system-ui" }}>Loading progress…</div>;

  const diag = learner?.diagnostics;
  const concepts = learner?.concepts || [];

  return (
    <div style={{ maxWidth: 860, margin: "0 auto", padding: 28, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ marginBottom: 4 }}>👨‍👩‍👧 Parent view</h1>
      <p style={{ color: "#6b7280", marginTop: 0 }}>A local snapshot of this browser's learning progress. Nothing leaves this device unless you export it.</p>

      {diag && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, margin: "20px 0" }}>
          {[
            ["Accuracy", `${Math.round(diag.accuracy * 100)}%`],
            ["Retention", `${Math.round(diag.retention * 100)}%`],
            ["Curiosity", `${Math.round(diag.curiosity * 100)}%`],
            ["Independence", `${Math.round(diag.independence * 100)}%`],
            ["Help accepted", `${Math.round(diag.helpAcceptance * 100)}%`],
            ["Concepts", String(concepts.length)],
          ].map(([label, value]) => (
            <div key={label} style={{ background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: 12, padding: 14, textAlign: "center" }}>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{value}</div>
              <div style={{ fontSize: 12, color: "#6b7280" }}>{label}</div>
            </div>
          ))}
        </div>
      )}

      <h2>Concepts</h2>
      {concepts.length === 0 ? (
        <p style={{ color: "#6b7280" }}>No concepts tracked yet. As your learner studies, Rocket will map what they know.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {concepts.map((c) => (
            <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", border: "1px solid #e5e7eb", borderRadius: 10 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{c.name}</div>
                <div style={{ fontSize: 12, color: "#6b7280" }}>{c.attempts} attempts · {c.correct} correct · {c.hints} hints</div>
              </div>
              <div style={{ width: 140, height: 8, background: "#e5e7eb", borderRadius: 999, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${Math.round(c.mastery * 100)}%`, background: c.mastery > 0.7 ? "#22c55e" : c.mastery > 0.4 ? "#f59e0b" : "#ef4444" }} />
              </div>
              <span style={{ fontSize: 13, fontWeight: 600, width: 44, textAlign: "right" }}>{Math.round(c.mastery * 100)}%</span>
            </div>
          ))}
        </div>
      )}

      {learner && learner.misconceptions.length > 0 && (
        <>
          <h2>Misconceptions being worked on</h2>
          {learner.misconceptions.map((m) => (
            <div key={m.id} style={{ padding: "10px 14px", border: "1px solid #fecaca", background: "#fef2f2", borderRadius: 10, marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>“{m.belief}”</div>
              <div style={{ fontSize: 12, color: "#991b1b" }}>Status: {m.status} · Evidence: {m.evidence.length} observations</div>
            </div>
          ))}
        </>
      )}

      <h2>Dungeons</h2>
      {dungeons.length === 0 ? (
        <p style={{ color: "#6b7280" }}>No dungeons yet. Open a new tab to forge one.</p>
      ) : (
        dungeons.map((d) => (
          <div key={d.id} style={{ padding: "12px 16px", border: "1px solid #e5e7eb", borderRadius: 12, marginBottom: 10 }}>
            <div style={{ fontWeight: 700 }}>🏰 {d.name}</div>
            <div style={{ fontSize: 13, color: "#6b7280" }}>
              {d.nodes.filter((n) => n.status === "completed" || n.status === "mastered").length}/{d.nodes.length} cleared · Created {new Date(d.createdAt).toLocaleDateString()}
            </div>
          </div>
        ))
      )}

      <h2>Learning plans</h2>
      {plans.length === 0 ? (
        <p style={{ color: "#6b7280" }}>No plans yet.</p>
      ) : (
        plans.map((p) => (
          <div key={p.key} style={{ padding: "12px 16px", border: "1px solid #e5e7eb", borderRadius: 12, marginBottom: 10 }}>
            <div style={{ fontWeight: 700 }}>{p.title}</div>
            <div style={{ fontSize: 13, color: "#6b7280" }}>{p.steps.filter((s) => s.status === "done").length}/{p.steps.length} steps done · via {p.planner}</div>
          </div>
        ))
      )}
    </div>
  );
}

const container = document.getElementById("root");
if (container) createRoot(container).render(<ParentApp />);
