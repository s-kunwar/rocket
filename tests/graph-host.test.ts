import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock IndexedDB storage before importing GraphHost
vi.mock("../extension/src/background/storage/indexed-db", () => {
  const store = new Map<string, unknown>();
  return {
    IndexedDBStorage: class {
      async get<T>(key: string): Promise<T | null> {
        return (store.get(key) as T) ?? null;
      }
      async set(key: string, value: unknown): Promise<void> {
        store.set(key, value);
      }
      async delete(key: string): Promise<void> {
        store.delete(key);
      }
      async clear(): Promise<void> {
        store.clear();
      }
    },
  };
});

import { GraphHost } from "../extension/src/background/graph-host";

describe("GraphHost dungeon generation", () => {
  let host: GraphHost;

  beforeEach(async () => {
    host = new GraphHost();
    await host.load();
  });

  it("generates a dungeon from goals with a linear path and boss last", async () => {
    const dungeon = await host.generateDungeonFromGoals(["What is a fraction", "Adding fractions", "Multiplying fractions"]);
    expect(dungeon).toBeDefined();
    expect(dungeon.nodes.length).toBeGreaterThanOrEqual(3);
    // Last node is the boss
    const last = dungeon.nodes[dungeon.nodes.length - 1]!;
    expect(last.type).toBe("boss");
    // First node has no prerequisites
    const first = dungeon.nodes[0]!;
    expect(first.prerequisites).toHaveLength(0);
    // Subsequent nodes depend on the previous
    for (let i = 1; i < dungeon.nodes.length; i++) {
      expect(dungeon.nodes[i]!.prerequisites).toContain(dungeon.nodes[i - 1]!.id);
    }
  });

  it("staggers spaced repetition due dates", async () => {
    const dungeon = await host.generateDungeonFromGoals(["Cells", "DNA", "Evolution"]);
    const dues = dungeon.nodes.map((n) => n.spacedRepetitionDue).filter((d) => d > 0);
    // At least some nodes have future review dates, and they are not all identical
    expect(dues.length).toBeGreaterThan(0);
    const unique = new Set(dues);
    expect(unique.size).toBeGreaterThan(1);
  });

  it("persists dungeons immediately so they survive a worker restart", async () => {
    const created = await host.generateDungeonFromGoals(["Algebra", "Geometry"]);
    // Simulate MV3 service-worker restart: brand-new GraphHost, same backing store.
    const restarted = new GraphHost();
    await restarted.load();
    const all = await restarted.getAllDungeons();
    expect(all.some((d) => d.id === created.id)).toBe(true);
    const fetched = await restarted.getDungeon(created.id);
    expect(fetched?.nodes).toHaveLength(2);
  });

  it("exports and imports learner data", async () => {
    await host.generateDungeonFromGoals(["Ancient Rome"]);
    const exported = await host.exportAll();
    expect(exported.version).toBe(1);
    expect(exported.learner).toBeDefined();
    expect(exported.dungeons).toBeDefined();

    const host2 = new GraphHost();
    await host2.load();
    await host2.importAll(exported);
    const graph = await host2.getGraph();
    expect(graph.id).toBe(exported.learner.id);
  });
});
