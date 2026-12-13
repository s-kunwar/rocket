import { describe, it, expect } from "vitest";
import { layoutDiagram, describeDiagramPlan, parseDiagramPlanChunk, mergeDiagramPlans } from "../shared/src/sketch";
import type { DiagramPlan } from "../shared/src/types";

const samplePlan: DiagramPlan = {
  nodes: [
    { id: "a", label: "Sunlight", type: "concept", x: 0, y: 0 },
    { id: "b", label: "Water", type: "concept", x: 0, y: 0 },
    { id: "c", label: "CO2", type: "concept", x: 0, y: 0 },
    { id: "d", label: "Glucose", type: "concept", x: 0, y: 0 },
    { id: "e", label: "Oxygen", type: "concept", x: 0, y: 0 },
  ],
  connections: [
    { from: "a", to: "d", label: "energy", type: "leads_to" },
    { from: "b", to: "d", label: "input", type: "leads_to" },
    { from: "c", to: "d", label: "input", type: "leads_to" },
    { from: "d", to: "e", label: "produces", type: "leads_to" },
  ],
  complete: true,
};

describe("layoutDiagram", () => {
  it("assigns depth layers via x position", () => {
    const laid = layoutDiagram(samplePlan);
    expect(laid.nodes).toHaveLength(5);
    const byId = new Map(laid.nodes.map((n) => [n.id, n]));
    // sources (depth 0) share the leftmost x; glucose (depth 1) is right of them; oxygen (depth 2) further right
    expect(byId.get("a")!.x).toBe(byId.get("b")!.x);
    expect(byId.get("d")!.x).toBeGreaterThan(byId.get("a")!.x);
    expect(byId.get("e")!.x).toBeGreaterThan(byId.get("d")!.x);
    // sources stack vertically
    expect(byId.get("b")!.y).toBeGreaterThan(byId.get("a")!.y);
  });

  it("computes a viewport that fits all nodes", () => {
    const laid = layoutDiagram(samplePlan);
    expect(laid.viewport).toBeDefined();
    expect(laid.viewport!.width).toBeGreaterThan(0);
    expect(laid.viewport!.height).toBeGreaterThan(0);
    for (const n of laid.nodes) {
      expect(n.x + 180).toBeLessThanOrEqual(laid.viewport!.width + 1);
      expect(n.y + 64).toBeLessThanOrEqual(laid.viewport!.height + 1);
    }
  });

  it("handles empty plan", () => {
    const laid = layoutDiagram({ nodes: [], connections: [], complete: true });
    expect(laid.nodes).toHaveLength(0);
  });

  it("caps node count at MAX_NODES", () => {
    const many: DiagramPlan = {
      nodes: Array.from({ length: 60 }, (_, i) => ({ id: `n${i}`, label: `Node ${i}`, type: "concept" as const, x: 0, y: 0 })),
      connections: [],
      complete: true,
    };
    const laid = layoutDiagram(many);
    expect(laid.nodes.length).toBeLessThanOrEqual(36);
  });
});

describe("describeDiagramPlan", () => {
  it("renders nodes and connections as text", () => {
    const text = describeDiagramPlan(samplePlan);
    expect(text).toContain("Sunlight");
    expect(text).toContain("Glucose");
    expect(text).toContain("->");
    expect(text).toContain("energy");
  });
});

describe("parseDiagramPlanChunk", () => {
  it("parses a chunk object", () => {
    const parsed = parseDiagramPlanChunk({ nodes: [{ id: "x", label: "X", type: "concept" }], connections: [] }, []);
    expect(parsed).not.toBeNull();
    expect(parsed!.nodes[0]!.label).toBe("X");
  });

  it("skips nodes whose ids already exist", () => {
    const parsed = parseDiagramPlanChunk({ nodes: [{ id: "x", label: "X", type: "concept" }] }, ["x"]);
    expect(parsed).not.toBeNull();
    expect(parsed!.nodes).toHaveLength(0);
  });

  it("returns null for invalid input", () => {
    expect(parseDiagramPlanChunk("not json", [])).toBeNull();
    expect(parseDiagramPlanChunk(null, [])).toBeNull();
    expect(parseDiagramPlanChunk({}, [])).toBeNull();
  });
});

describe("mergeDiagramPlans", () => {
  it("merges nodes and dedupes by id", () => {
    const a: DiagramPlan = { nodes: [{ id: "1", label: "One", type: "concept", x: 0, y: 0 }], connections: [], complete: false };
    const b: DiagramPlan = { nodes: [{ id: "1", label: "One dup", type: "concept", x: 0, y: 0 }, { id: "2", label: "Two", type: "concept", x: 0, y: 0 }], connections: [], complete: true };
    const merged = mergeDiagramPlans(a, b);
    expect(merged.nodes).toHaveLength(2);
  });
});
