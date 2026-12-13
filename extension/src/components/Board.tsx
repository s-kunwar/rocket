import React, { useRef, useEffect, useState, useCallback } from "react";
import type { DiagramPlan, DiagramNode } from "@shared/types";
import { layoutDiagram } from "@shared/sketch";

interface BoardProps {
  plan: DiagramPlan | null;
  onClose: () => void;
  onNodeClick?: (node: DiagramNode) => void;
}

const NODE_COLORS: Record<DiagramNode["type"], string> = {
  concept: "#dbeafe",
  step: "#fef3c7",
  example: "#dcfce7",
  question: "#fce7f3",
  answer: "#ede9fe",
  branch: "#ffedd5",
};

export function Board({ plan, onClose, onNodeClick }: BoardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const [laidOut, setLaidOut] = useState<DiagramPlan | null>(null);

  useEffect(() => {
    if (plan) {
      const laid = layoutDiagram(plan);
      setLaidOut(laid);
      fitToView(laid);
    }
  }, [plan]);

  const fitToView = useCallback((p: DiagramPlan) => {
    const container = containerRef.current;
    if (!container || !p.viewport) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const s = Math.min(cw / (p.viewport.width + 80), ch / (p.viewport.height + 80), 1.5);
    setScale(Math.max(0.2, s));
    setOffset({ x: 20, y: 20 });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !laidOut) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const container = containerRef.current;
    if (!container) return;
    canvas.width = container.clientWidth * dpr;
    canvas.height = container.clientHeight * dpr;
    canvas.style.width = `${container.clientWidth}px`;
    canvas.style.height = `${container.clientHeight}px`;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, container.clientWidth, container.clientHeight);

    ctx.save();
    ctx.translate(offset.x, offset.y);
    ctx.scale(scale, scale);

    // Connections
    const nodeMap = new Map(laidOut.nodes.map((n) => [n.id, n]));
    for (const conn of laidOut.connections) {
      const from = nodeMap.get(conn.from);
      const to = nodeMap.get(conn.to);
      if (!from || !to) continue;
      const x1 = from.x + (from.width || 180);
      const y1 = from.y + (from.height || 64) / 2;
      const x2 = to.x;
      const y2 = to.y + (to.height || 64) / 2;
      ctx.strokeStyle = "#6b7280";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.bezierCurveTo(x1 + 40, y1, x2 - 40, y2, x2, y2);
      ctx.stroke();
      // Arrowhead
      ctx.fillStyle = "#6b7280";
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - 10, y2 - 5);
      ctx.lineTo(x2 - 10, y2 + 5);
      ctx.closePath();
      ctx.fill();
      if (conn.label) {
        ctx.fillStyle = "#374151";
        ctx.font = "12px system-ui";
        ctx.fillText(conn.label, (x1 + x2) / 2, (y1 + y2) / 2 - 6);
      }
    }

    // Nodes
    for (const node of laidOut.nodes) {
      const w = node.width || 180;
      const h = node.height || 64;
      ctx.fillStyle = NODE_COLORS[node.type] || "#f3f4f6";
      ctx.strokeStyle = "#9ca3af";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(node.x, node.y, w, h, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#111827";
      ctx.font = "600 14px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label = node.label.length > 28 ? node.label.slice(0, 28) + "…" : node.label;
      ctx.fillText(label, node.x + w / 2, node.y + h / 2);
    }

    ctx.restore();
  }, [laidOut, scale, offset]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setScale((s) => Math.max(0.2, Math.min(3, s - e.deltaY * 0.001)));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    setDragging(true);
    dragStart.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    setOffset({ x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y });
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    setDragging(false);
    if (!laidOut) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = (e.clientX - rect.left - offset.x) / scale;
    const my = (e.clientY - rect.top - offset.y) / scale;
    const clicked = laidOut.nodes.find(
      (n) => mx >= n.x && mx <= n.x + (n.width || 180) && my >= n.y && my <= n.y + (n.height || 64)
    );
    if (clicked) onNodeClick?.(clicked);
  };

  if (!plan) return null;

  return (
    <div className="rocket-board" style={{ display: "flex", flexDirection: "column", height: "100%", background: "#fff", borderRadius: 12, overflow: "hidden", boxShadow: "0 8px 32px rgba(0,0,0,0.2)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", background: "#f9fafb", borderBottom: "1px solid #e5e7eb" }}>
        <span style={{ fontWeight: 600, fontSize: 14 }}>📐 Diagram {plan.complete ? "" : "(partial)"}</span>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => laidOut && fitToView(laidOut)} style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid #d1d5db", background: "#fff", cursor: "pointer", fontSize: 12 }}>Fit</button>
          <button onClick={() => setScale((s) => Math.min(3, s * 1.2))} style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid #d1d5db", background: "#fff", cursor: "pointer", fontSize: 12 }}>+</button>
          <button onClick={() => setScale((s) => Math.max(0.2, s / 1.2))} style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid #d1d5db", background: "#fff", cursor: "pointer", fontSize: 12 }}>−</button>
          <button onClick={onClose} style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid #d1d5db", background: "#fff", cursor: "pointer", fontSize: 12 }}>✕</button>
        </div>
      </div>
      <div
        ref={containerRef}
        style={{ flex: 1, overflow: "hidden", cursor: dragging ? "grabbing" : "grab", position: "relative" }}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => setDragging(false)}
      >
        <canvas ref={canvasRef} style={{ display: "block" }} />
      </div>
      <div style={{ padding: "6px 12px", fontSize: 11, color: "#6b7280", background: "#f9fafb", borderTop: "1px solid #e5e7eb" }}>
        Scroll to zoom · Drag to pan · Click a node to ask about it
      </div>
    </div>
  );
}
