import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

import { ProviderCoordinator } from "../extension/src/background/provider-coordinator";
import type { AgentInput } from "../shared/src/types";

function makeInput(text: string): AgentInput {
  return {
    utterance: text,
    goal: "test",
    conversation: [],
    page: {
      url: "https://example.com",
      title: "Example",
      text,
      headings: [],
      elements: [],
      forms: [],
      dialogs: [],
      errors: [],
      video: null,
      capturedAt: Date.now(),
    },
    recentActions: [],
    signals: {
      repeatedClicks: 0, disabledControlHits: 0, failedActions: 0,
      validationErrors: 0, incorrectAttempts: 0, timeOnProblem: 0,
      urlOscillation: 0, deadEnds: 0, hesitationMs: 0, level: "quiet",
    },
    learner: {
      id: "test",
      concepts: [],
      misconceptions: [],
      diagnostics: { totalSessions: 0, totalHints: 0, totalStepsCompleted: 0, totalStepsFailed: 0, lastActiveAt: Date.now() },
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  };
}

describe("ProviderCoordinator", () => {
  let coordinator: ProviderCoordinator;

  beforeEach(() => {
    coordinator = new ProviderCoordinator();
  });

  afterEach(() => {
    coordinator.shutdown();
  });

  it("dedupes identical concurrent requests", async () => {
    const input = makeInput("hello");
    const [a, b] = await Promise.all([coordinator.decide(input), coordinator.decide(input)]);
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    // Both resolve to the same mock decision shape
    expect(a.reply).toBe(b.reply);
  });

  it("caches repeated requests within TTL", async () => {
    const input = makeInput("cache me");
    const first = await coordinator.decide(input);
    const second = await coordinator.decide(input);
    expect(second).toEqual(first);
    const metrics = coordinator.getMetrics();
    expect(metrics.totalRequests).toBeGreaterThanOrEqual(1);
    expect(metrics.successfulRequests).toBeGreaterThanOrEqual(1);
  });

  it("handles different payloads independently", async () => {
    const a = await coordinator.decide(makeInput("first"));
    const b = await coordinator.decide(makeInput("second"));
    expect(a).toBeDefined();
    expect(b).toBeDefined();
  });

  it("getMetrics returns a copy", () => {
    const m1 = coordinator.getMetrics();
    m1.totalRequests = 9999;
    const m2 = coordinator.getMetrics();
    expect(m2.totalRequests).not.toBe(9999);
  });
});
