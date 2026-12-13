import type { LearnerState, ConceptState, Plan, DungeonMap, DungeonNode, ExportData, PlanEvent, UserSettings, CustomCharacter } from "@shared/types";
import { IndexedDBStorage } from "./storage/indexed-db";
import { defaultLearner } from "./session-manager";
import { log } from "@shared/logger";

const logger = log("graph-host");

const GRAPH_KEY = "rocket.learnerGraph";
const DUNGEONS_KEY = "rocket.dungeons";
const PLANS_KEY = "rocket.plans";
const SETTINGS_KEY = "rocket.settings";
const CHARACTER_KEY = "rocket.customCharacter";

export class GraphHost {
  private storage = new IndexedDBStorage();
  private graph: LearnerState | null = null;
  private dungeons = new Map<string, DungeonMap>();
  private plans = new Map<string, Plan>();

  async load(): Promise<void> {
    try {
      const [graph, dungeons, plans] = await Promise.all([
        this.storage.get<LearnerState>(GRAPH_KEY),
        this.storage.get<Record<string, DungeonMap>>(DUNGEONS_KEY),
        this.storage.get<Record<string, Plan>>(PLANS_KEY),
      ]);
      this.graph = graph || defaultLearner();
      this.dungeons = new Map(Object.entries(dungeons || {}));
      this.plans = new Map(Object.entries(plans || {}));
      logger.info("Graph loaded", { concepts: this.graph.concepts.length, dungeons: this.dungeons.size, plans: this.plans.size });
    } catch (e) {
      logger.error("Graph load failed", { error: e instanceof Error ? e.message : String(e) });
      this.graph = defaultLearner();
    }
  }

  async getGraph(): Promise<LearnerState> {
    if (!this.graph) await this.load();
    return this.graph!;
  }

  async recordEvent(event: PlanEvent): Promise<void> {
    if (!this.graph) await this.load();
    const g = this.graph!;
    const details = event.details || {};
    const conceptId = details.conceptId as string | undefined;

    switch (event.type) {
      case "step_completed": {
        if (conceptId) {
          const c = g.concepts.find((x) => x.id === conceptId);
          if (c) {
            c.attempts++;
            c.correct++;
            c.mastery = Math.min(1, c.mastery + 0.1);
            c.lastExposure = Date.now();
            c.spacedRepetitionDue = nextReview(c.mastery, Date.now());
          }
        }
        for (const plan of this.plans.values()) {
          const step = plan.steps.find((s) => s.id === event.stepId);
          if (step) {
            step.status = "done";
            step.completedAt = Date.now();
            step.evidence = (details.evidence as string) || step.evidence;
            plan.updatedAt = Date.now();
            plan.eventHistory.push({ ...event, timestamp: Date.now() });
          }
        }
        break;
      }
      case "step_failed": {
        if (conceptId) {
          const c = g.concepts.find((x) => x.id === conceptId);
          if (c) {
            c.attempts++;
            c.struggles++;
            c.mastery = Math.max(0, c.mastery - 0.05);
            c.spacedRepetitionDue = Date.now() + 60 * 60 * 1000;
          }
        }
        for (const plan of this.plans.values()) {
          const step = plan.steps.find((s) => s.id === event.stepId);
          if (step) {
            step.status = "blocked";
            plan.updatedAt = Date.now();
            plan.eventHistory.push({ ...event, timestamp: Date.now() });
          }
        }
        break;
      }
      case "hint_given": {
        if (conceptId) {
          const c = g.concepts.find((x) => x.id === conceptId);
          if (c) c.hints++;
        }
        break;
      }
      case "misconception_detected": {
        const belief = details.belief as string | undefined;
        const evidence = (details.evidence as string[]) || [];
        if (conceptId && belief) {
          const existing = g.misconceptions.find((m) => m.conceptId === conceptId && m.belief === belief);
          if (existing) {
            existing.status = "recurring";
            existing.evidence.push(...evidence);
          } else {
            g.misconceptions.push({ id: crypto.randomUUID(), conceptId, belief, evidence, status: "active" });
          }
        }
        break;
      }
      case "resource_opened": {
        const conceptIds = (details.conceptIds as string[]) || [];
        for (const cid of conceptIds) {
          const c = g.concepts.find((x) => x.id === cid);
          if (c) {
            c.exposures++;
            c.dwellTime += 60000;
            c.lastExposure = Date.now();
          }
        }
        break;
      }
    }
    g.lastUpdated = Date.now();
    this.scheduleWrite();
  }

  async upsertConcept(concept: Partial<ConceptState> & { id: string }): Promise<void> {
    if (!this.graph) await this.load();
    const g = this.graph!;
    const existing = g.concepts.find((c) => c.id === concept.id);
    if (existing) Object.assign(existing, concept);
    else g.concepts.push(concept as ConceptState);
    this.scheduleWrite();
  }

  async getConcept(conceptId: string): Promise<ConceptState | undefined> {
    if (!this.graph) await this.load();
    return this.graph!.concepts.find((c) => c.id === conceptId);
  }

  async getConceptsForReview(): Promise<ConceptState[]> {
    if (!this.graph) await this.load();
    const now = Date.now();
    return this.graph!.concepts
      .filter((c) => c.mastery < 0.8 && (c.spacedRepetitionDue || 0) <= now)
      .sort((a, b) => (a.spacedRepetitionDue || 0) - (b.spacedRepetitionDue || 0));
  }

  async getDungeon(dungeonId: string): Promise<DungeonMap | undefined> {
    if (!this.graph) await this.load();
    return this.dungeons.get(dungeonId);
  }

  async getAllDungeons(): Promise<DungeonMap[]> {
    if (!this.graph) await this.load();
    return Array.from(this.dungeons.values());
  }

  async createDungeon(dungeon: DungeonMap): Promise<void> {
    this.dungeons.set(dungeon.id, dungeon);
    await this.flushWrites();
  }

  async updateDungeon(dungeonId: string, updates: Partial<DungeonMap>): Promise<void> {
    const d = this.dungeons.get(dungeonId);
    if (d) {
      Object.assign(d, updates, { updatedAt: Date.now() });
      await this.flushWrites();
    }
  }

  async updateDungeonNode(dungeonId: string, nodeId: string, updates: Partial<DungeonNode>): Promise<void> {
    const d = this.dungeons.get(dungeonId);
    if (!d) return;
    const node = d.nodes.find((n) => n.id === nodeId);
    if (node) {
      Object.assign(node, updates);
      d.updatedAt = Date.now();
      await this.flushWrites();
    }
  }

  async generateDungeonFromGoals(goals: string[]): Promise<DungeonMap> {
    const dungeon: DungeonMap = {
      id: crypto.randomUUID(),
      name: "Learning Dungeon",
      theme: "classic",
      nodes: [],
      connections: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const now = Date.now();
    goals.forEach((goal, i) => {
      const node: DungeonNode = {
        id: crypto.randomUUID(),
        conceptId: goal,
        title: goal,
        description: `Master ${goal}`,
        type: i === goals.length - 1 ? "boss" : i % 3 === 0 ? "challenge" : "review",
        difficulty: 1 + (i % 3),
        prerequisites: i > 0 ? [dungeon.nodes[i - 1]!.id] : [],
        status: i === 0 ? "available" : "locked",
        attempts: 0,
        bestScore: 0,
        masteryThreshold: 0.8,
        spacedRepetitionDue: now + (i + 1) * 24 * 60 * 60 * 1000,
        x: 80 + (i % 4) * 220,
        y: 80 + Math.floor(i / 4) * 180,
      };
      dungeon.nodes.push(node);
      if (i > 0) dungeon.connections.push({ from: dungeon.nodes[i - 1]!.id, to: node.id, type: "path" });
    });
    dungeon.currentNodeId = dungeon.nodes[0]?.id;
    await this.createDungeon(dungeon);
    return dungeon;
  }

  async getPlan(key: string): Promise<Plan | undefined> {
    return this.plans.get(key);
  }

  async getAllPlans(): Promise<Plan[]> {
    return Array.from(this.plans.values());
  }

  async savePlan(plan: Plan): Promise<void> {
    this.plans.set(plan.key, plan);
    this.scheduleWrite();
  }

  async deletePlan(key: string): Promise<void> {
    this.plans.delete(key);
    this.scheduleWrite();
  }

  async exportAll(settings?: UserSettings): Promise<ExportData> {
    if (!this.graph) await this.load();
    const storedSettings = (await this.storage.get<UserSettings>(SETTINGS_KEY)) || settings;
    const character = await this.storage.get<CustomCharacter>(CHARACTER_KEY);
    return {
      version: 1,
      exportedAt: Date.now(),
      learner: this.graph!,
      dungeons: Array.from(this.dungeons.values()),
      plans: Array.from(this.plans.values()),
      conversationHistory: [],
      settings: storedSettings as UserSettings,
      customCharacter: character,
    };
  }

  async importAll(data: ExportData): Promise<void> {
    if (data.version !== 1) throw new Error(`Unsupported export version: ${data.version}`);
    this.graph = data.learner;
    this.dungeons = new Map(data.dungeons.map((d) => [d.id, d]));
    this.plans = new Map(data.plans.map((p) => [p.key, p]));
    await Promise.all([
      this.storage.set(GRAPH_KEY, this.graph),
      this.storage.set(DUNGEONS_KEY, Object.fromEntries(this.dungeons)),
      this.storage.set(PLANS_KEY, Object.fromEntries(this.plans)),
      this.storage.set(SETTINGS_KEY, data.settings),
    ]);
    if (data.customCharacter) await this.storage.set(CHARACTER_KEY, data.customCharacter);
    logger.info("Import completed", { concepts: this.graph.concepts.length, dungeons: this.dungeons.size, plans: this.plans.size });
  }

  // MV3 service workers are ephemeral: Chrome can terminate the worker as
  // soon as a message handler settles, killing any pending setTimeout.
  // Persistence must therefore be awaited write-through, never debounced.
  // scheduleWrite coalesces bursts within the same tick only.
  private writeInFlight: Promise<void> | null = null;

  private scheduleWrite(): void {
    void this.flushWrites();
  }

  async flushWrites(): Promise<void> {
    if (this.writeInFlight) {
      // A write is already running; chain one more pass after it so the
      // latest in-memory state is what lands in IndexedDB.
      try { await this.writeInFlight; } catch { /* previous write error already logged */ }
    }
    this.writeInFlight = (async () => {
      await Promise.all([
        this.storage.set(GRAPH_KEY, this.graph),
        this.storage.set(DUNGEONS_KEY, Object.fromEntries(this.dungeons)),
        this.storage.set(PLANS_KEY, Object.fromEntries(this.plans)),
      ]);
    })();
    try {
      await this.writeInFlight;
    } catch (e) {
      logger.error("Graph write failed", { error: e instanceof Error ? e.message : String(e) });
    } finally {
      this.writeInFlight = null;
    }
  }

  onTabClosed(_tabId: number): void {}
}

export function nextReview(mastery: number, now: number): number {
  const days = mastery < 0.3 ? 1 : mastery < 0.6 ? 3 : mastery < 0.8 ? 7 : 21;
  return now + days * 24 * 60 * 60 * 1000;
}
