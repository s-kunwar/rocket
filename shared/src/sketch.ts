import type { DiagramPlan, DiagramNode, DiagramConnection, Rect } from "./types";

const NODE_W = 180;
const NODE_H = 64;
const GAP_X = 60;
const GAP_Y = 50;
const MAX_NODES = 36;

export function layoutDiagram(plan: DiagramPlan): DiagramPlan {
  const nodes = plan.nodes.slice(0, MAX_NODES);
  if (nodes.length === 0) return { ...plan, nodes, connections: plan.connections, complete: plan.complete };

  const ids = new Set(nodes.map((n) => n.id));
  const connections = plan.connections.filter((c) => ids.has(c.from) && ids.has(c.to));

  const depth = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const c of connections) {
    if (!children.has(c.from)) children.set(c.from, []);
    children.get(c.from)!.push(c.to);
  }
  const roots = nodes.filter((n) => !connections.some((c) => c.to === n.id)).map((n) => n.id);
  const queue: Array<[string, number]> = roots.map((id) => [id, 0]);
  const visited = new Set<string>();
  while (queue.length) {
    const [id, d] = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    depth.set(id, Math.max(depth.get(id) || 0, d));
    for (const child of children.get(id) || []) queue.push([child, d + 1]);
  }
  for (const n of nodes) if (!depth.has(n.id)) depth.set(n.id, 0);

  const byDepth = new Map<number, DiagramNode[]>();
  for (const n of nodes) {
    const d = depth.get(n.id) || 0;
    if (!byDepth.has(d)) byDepth.set(d, []);
    byDepth.get(d)!.push(n);
  }

  const laid: DiagramNode[] = [];
  let maxX = 0;
  let maxY = 0;
  const sortedDepths = [...byDepth.keys()].sort((a, b) => a - b);
  sortedDepths.forEach((d, di) => {
    const row = byDepth.get(d)!;
    row.forEach((node, i) => {
      const x = 40 + di * (NODE_W + GAP_X);
      const y = 40 + i * (NODE_H + GAP_Y);
      laid.push({ ...node, x, y, width: node.width || NODE_W, height: node.height || NODE_H });
      maxX = Math.max(maxX, x + NODE_W);
      maxY = Math.max(maxY, y + NODE_H);
    });
  });

  const viewport: Rect = { x: 0, y: 0, width: maxX + 40, height: maxY + 40 };
  return { nodes: laid, connections, complete: plan.complete, viewport };
}

export function describeDiagramPlan(plan: DiagramPlan): string {
  const lines = plan.nodes.map((n) => `- ${n.id}: ${n.label} (${n.type})`);
  const conns = plan.connections.map((c) => `${c.from} -> ${c.to}${c.label ? ` (${c.label})` : ""}`);
  return `Nodes:\n${lines.join("\n")}\nConnections:\n${conns.join("\n")}`;
}

export function parseDiagramPlanChunk(raw: unknown, existingIds: string[]): DiagramPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { nodes?: unknown; connections?: unknown; complete?: unknown };
  if (!Array.isArray(obj.nodes)) return null;
  const existing = new Set(existingIds);
  const nodes: DiagramNode[] = [];
  for (const n of obj.nodes as Array<Record<string, unknown>>) {
    const id = String(n.id || "");
    if (!id || existing.has(id)) continue;
    nodes.push({
      id,
      label: String(n.label || id),
      type: (["concept", "step", "example", "question", "answer", "branch"].includes(String(n.type)) ? String(n.type) : "step") as DiagramNode["type"],
      x: Number(n.x) || 0,
      y: Number(n.y) || 0,
      width: n.width ? Number(n.width) : undefined,
      height: n.height ? Number(n.height) : undefined,
    });
  }
  const connections: DiagramConnection[] = Array.isArray(obj.connections)
    ? (obj.connections as Array<Record<string, unknown>>)
        .filter((c) => c.from && c.to)
        .map((c) => ({
          from: String(c.from),
          to: String(c.to),
          label: c.label ? String(c.label) : undefined,
          type: (["prerequisite", "leads_to", "example_of", "branch", "contrast"].includes(String(c.type)) ? String(c.type) : "leads_to") as DiagramConnection["type"],
        }))
    : [];
  return { nodes, connections, complete: !!obj.complete };
}

export function mergeDiagramPlans(base: DiagramPlan, chunk: DiagramPlan): DiagramPlan {
  const ids = new Set(base.nodes.map((n) => n.id));
  const nodes = [...base.nodes, ...chunk.nodes.filter((n) => !ids.has(n.id))].slice(0, MAX_NODES);
  const nodeIds = new Set(nodes.map((n) => n.id));
  const seen = new Set<string>();
  const connections: DiagramConnection[] = [];
  for (const c of [...base.connections, ...chunk.connections]) {
    if (!nodeIds.has(c.from) || !nodeIds.has(c.to)) continue;
    const key = `${c.from}->${c.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    connections.push(c);
  }
  return layoutDiagram({ nodes, connections, complete: chunk.complete });
}
