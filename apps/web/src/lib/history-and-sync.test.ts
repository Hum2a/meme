import { describe, expect, it, vi } from "vitest";
import {
  NamedHistoryStack,
  OfflineSyncQueue,
  type SyncQueueItem,
} from "./history-and-sync";

interface CanvasState {
  templateId: string;
  layers: Array<{ id: string; text: string }>;
}

describe("NamedHistoryStack", () => {
  it("supports push, undo, redo, jumpTo, current, and listEntries", () => {
    let clock = 1000;
    const stack = new NamedHistoryStack<CanvasState>({
      now: () => (clock += 100),
    });

    expect(stack.current()).toBeNull();
    expect(stack.undo()).toBeNull();
    expect(stack.redo()).toBeNull();
    expect(stack.listEntries()).toEqual([]);

    const s0: CanvasState = { templateId: "drake", layers: [{ id: "1", text: "v0" }] };
    const s1: CanvasState = { templateId: "drake", layers: [{ id: "1", text: "v1" }] };
    const s2: CanvasState = { templateId: "drake", layers: [{ id: "1", text: "v2" }] };

    stack.push("Initial", s0);
    stack.push("Edit top", s1);
    stack.push("Edit final", s2);

    expect(stack.size).toBe(3);
    expect(stack.currentIndex).toBe(2);
    expect(stack.current()).toEqual(s2);
    expect(stack.listEntries().map((e) => e.label)).toEqual([
      "Initial",
      "Edit top",
      "Edit final",
    ]);

    expect(stack.undo()).toEqual(s1);
    expect(stack.currentIndex).toBe(1);
    expect(stack.undo()).toEqual(s0);
    expect(stack.currentIndex).toBe(0);
    expect(stack.undo()).toBeNull();

    expect(stack.redo()).toEqual(s1);
    expect(stack.redo()).toEqual(s2);
    expect(stack.redo()).toBeNull();

    expect(stack.jumpTo(0)).toEqual(s0);
    expect(stack.currentIndex).toBe(0);
    expect(stack.jumpTo(-1)).toBeNull();
    expect(stack.jumpTo(99)).toBeNull();
    expect(stack.jumpTo(1.5)).toBeNull();
    expect(stack.currentIndex).toBe(0);
  });

  it("deep-clones pushed and returned states so mutations never corrupt history", () => {
    const stack = new NamedHistoryStack<CanvasState>();
    const input: CanvasState = {
      templateId: "doge",
      layers: [{ id: "top", text: "such original" }],
    };

    const pushed = stack.push("Initial", input);
    input.layers[0].text = "mutated input";
    pushed.state.layers[0].text = "mutated return";

    const current = stack.current();
    expect(current?.layers[0].text).toBe("such original");
    if (current) {
      current.layers[0].text = "mutated current";
    }

    const listed = stack.listEntries();
    expect(listed[0].state.layers[0].text).toBe("such original");
    listed[0].state.layers[0].text = "mutated list";

    expect(stack.jumpTo(0)?.layers[0].text).toBe("such original");
  });

  it("truncates forward redo branch when pushing after undo", () => {
    const stack = new NamedHistoryStack<{ value: number }>();
    stack.push("A", { value: 1 });
    stack.push("B", { value: 2 });
    stack.push("C", { value: 3 });

    expect(stack.undo()).toEqual({ value: 2 });
    stack.push("D", { value: 4 });

    expect(stack.size).toBe(3);
    expect(stack.currentIndex).toBe(2);
    expect(stack.listEntries().map((e) => e.label)).toEqual(["A", "B", "D"]);
    expect(stack.redo()).toBeNull();
    expect(stack.undo()).toEqual({ value: 2 });
  });

  it("enforces maxEntries cap by evicting oldest entries (default 50)", () => {
    const defaultStack = new NamedHistoryStack<{ n: number }>();
    for (let i = 0; i < 60; i += 1) {
      defaultStack.push(`step-${i}`, { n: i });
    }
    expect(defaultStack.size).toBe(50);
    expect(defaultStack.currentIndex).toBe(49);
    expect(defaultStack.listEntries()[0].label).toBe("step-10");
    expect(defaultStack.current()).toEqual({ n: 59 });

    const smallStack = new NamedHistoryStack<{ n: number }>({ maxEntries: 3 });
    smallStack.push("s0", { n: 0 });
    smallStack.push("s1", { n: 1 });
    smallStack.push("s2", { n: 2 });
    smallStack.push("s3", { n: 3 });

    expect(smallStack.size).toBe(3);
    expect(smallStack.listEntries().map((e) => e.label)).toEqual(["s1", "s2", "s3"]);
    expect(smallStack.jumpTo(0)).toEqual({ n: 1 });
  });
});

describe("OfflineSyncQueue", () => {
  it("queues draft and share-link items and drains all on success", async () => {
    let now = 5000;
    const queue = new OfflineSyncQueue({ now: () => (now += 10) });

    queue.enqueue({
      id: "d1",
      kind: "draft",
      payload: { templateId: "drake", text: "hi" },
    });
    queue.enqueue({
      id: "s1",
      kind: "share-link",
      payload: { slug: "abc123" },
    });

    expect(queue.size).toBe(2);
    expect(queue.list().map((i) => ({ id: i.id, kind: i.kind, attempts: i.attempts }))).toEqual([
      { id: "d1", kind: "draft", attempts: 0 },
      { id: "s1", kind: "share-link", attempts: 0 },
    ]);

    const sent: string[] = [];
    const sender = vi.fn(async (item: SyncQueueItem) => {
      sent.push(item.id);
    });

    const result = await queue.drain(sender);

    expect(sent).toEqual(["d1", "s1"]);
    expect(result.succeeded.map((i) => i.id)).toEqual(["d1", "s1"]);
    expect(result.failed).toEqual([]);
    expect(result.remaining).toBe(0);
    expect(queue.size).toBe(0);
  });

  it("retains failed items with incremented attempts and succeeds on subsequent retry", async () => {
    const queue = new OfflineSyncQueue();
    queue.enqueue({ id: "d1", kind: "draft", payload: { step: 1 } });
    queue.enqueue({ id: "s1", kind: "share-link", payload: { step: 2 } });
    queue.enqueue({ id: "d2", kind: "draft", payload: { step: 3 } });

    const firstDrain = await queue.drain(async (item) => {
      if (item.id === "s1" || item.id === "d2") {
        throw new Error("offline");
      }
    });

    expect(firstDrain.succeeded.map((i) => i.id)).toEqual(["d1"]);
    expect(firstDrain.failed.map((i) => ({ id: i.id, attempts: i.attempts }))).toEqual([
      { id: "s1", attempts: 1 },
      { id: "d2", attempts: 1 },
    ]);
    expect(firstDrain.remaining).toBe(2);
    expect(queue.list().map((i) => ({ id: i.id, attempts: i.attempts }))).toEqual([
      { id: "s1", attempts: 1 },
      { id: "d2", attempts: 1 },
    ]);

    const secondDrain = await queue.drain(async (item) => {
      if (item.id === "d2") {
        throw new Error("still offline");
      }
    });

    expect(secondDrain.succeeded.map((i) => i.id)).toEqual(["s1"]);
    expect(secondDrain.failed.map((i) => ({ id: i.id, attempts: i.attempts }))).toEqual([
      { id: "d2", attempts: 2 },
    ]);
    expect(secondDrain.remaining).toBe(1);

    const thirdDrain = await queue.drain(async () => {});
    expect(thirdDrain.succeeded.map((i) => i.id)).toEqual(["d2"]);
    expect(thirdDrain.failed).toEqual([]);
    expect(thirdDrain.remaining).toBe(0);
    expect(queue.size).toBe(0);
  });

  it("deep-clones payloads so external mutations do not corrupt queued items", () => {
    const queue = new OfflineSyncQueue();
    const payload = { nested: { text: "before" } };
    queue.enqueue({ id: "d1", kind: "draft", payload });
    payload.nested.text = "after";

    expect(queue.list()[0].payload).toEqual({ nested: { text: "before" } });
  });
});
