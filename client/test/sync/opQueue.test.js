import { describe, expect, it } from "vitest";
import { OpQueue } from "../../src/features/canvas/sync/OpQueue.js";
import { createThrottle } from "../../src/features/canvas/sync/throttle.js";

const create = (id) => ({ kind: "create", id, type: "note", z: 1, data: {} });
const update = (id, patch = { x: 1 }) => ({ kind: "update", id, patch });
const remove = (id) => ({ kind: "delete", id });

describe("OpQueue", () => {
  it("gives every change its own opId and hands them out in batches in order", () => {
    const queue = new OpQueue();
    queue.enqueue([create("a"), update("a"), remove("a")]);
    expect(queue.size).toBe(3);

    const batch = queue.nextBatch();
    expect(batch.ops.map((op) => op.kind)).toEqual(["create", "update", "delete"]);
    expect(new Set(batch.ops.map((op) => op.opId)).size).toBe(3);
    expect(queue.nextBatch()).toBeNull();
    expect(queue.size).toBe(3); // still counted until the server confirms them
  });

  it("never puts more than 100 changes in one batch", () => {
    const queue = new OpQueue();
    queue.enqueue(Array.from({ length: 250 }, (_, i) => create(`id${i}`)));
    const sizes = [];
    for (let batch = queue.nextBatch(); batch; batch = queue.nextBatch())
      sizes.push(batch.ops.length);
    expect(sizes).toEqual([100, 100, 50]);
  });

  it("sorts the server's answer into accepted and rejected, matching by position", () => {
    const queue = new OpQueue();
    queue.enqueue([create("a"), update("b"), remove("c")]);
    const { batchId } = queue.nextBatch();

    const { accepted, rejected } = queue.acknowledge(batchId, [
      { status: "ok", rev: 1 },
      { status: "rejected", reason: "NOT_FOUND" },
      { status: "ok" },
    ]);
    expect(accepted.map(({ op, rev }) => [op.id, rev])).toEqual([
      ["a", 1],
      ["c", undefined],
    ]);
    expect(rejected.map(({ op, reason }) => [op.id, reason])).toEqual([["b", "NOT_FOUND"]]);
    expect(queue.size).toBe(0);
  });

  it("treats a missing result as a rejection rather than losing the change silently", () => {
    const queue = new OpQueue();
    queue.enqueue([create("a")]);
    const { batchId } = queue.nextBatch();
    expect(queue.acknowledge(batchId, []).rejected).toHaveLength(1);
  });

  it("puts everything in flight back at the front, in the original order, when the line drops", () => {
    const queue = new OpQueue();
    queue.enqueue([create("a")]);
    queue.nextBatch();
    queue.enqueue([create("b")]);
    queue.nextBatch();
    queue.enqueue([create("c")]);

    queue.returnAllInflight();
    const ids = [];
    for (let batch = queue.nextBatch(); batch; batch = queue.nextBatch()) {
      ids.push(...batch.ops.map((op) => op.id));
    }
    expect(ids).toEqual(["a", "b", "c"]);
  });

  it("can return a single batch, and ignores one it does not know", () => {
    const queue = new OpQueue();
    queue.enqueue([create("a")]);
    const { batchId } = queue.nextBatch();
    queue.returnBatch("unknown");
    queue.returnBatch(batchId);
    expect(queue.unsent).toHaveLength(1);
    expect(queue.inflight.size).toBe(0);
  });

  it("keeps refused-for-now changes (with their opId) at the front for a retry", () => {
    const queue = new OpQueue();
    queue.enqueue([create("a"), create("b")]);
    const first = queue.nextBatch();
    queue.enqueue([create("c")]);
    queue.acknowledge(first.batchId, []);
    queue.requeue([first.ops[0]]);
    const next = queue.nextBatch();
    expect(next.ops.map((op) => op.id)).toEqual(["a", "c"]);
    expect(next.ops[0].opId).toBe(first.ops[0].opId);
  });

  it("refuses to hold more than its cap", () => {
    const queue = new OpQueue({ cap: 3 });
    expect(queue.enqueue([create("a"), create("b")])).toBe(true);
    expect(queue.enqueue([create("c"), create("d")])).toBe(false);
    expect(queue.size).toBe(2);
    expect(queue.enqueue([create("c")])).toBe(true);
  });

  describe("reconcile (after reloading the board from the server)", () => {
    const run = (waiting, known) => {
      const queue = new OpQueue();
      queue.enqueue(waiting);
      queue.reconcile(known);
      return queue.unsent.map(({ op }) => `${op.kind}:${op.id}`);
    };

    it("skips a create the server already has", () => {
      expect(run([create("a"), create("b")], ["a"])).toEqual(["create:b"]);
    });

    it("keeps an update only when the element exists", () => {
      expect(run([update("a"), update("gone")], ["a"])).toEqual(["update:a"]);
    });

    it("lets updates and deletes follow a create that is still waiting", () => {
      expect(run([create("n"), update("n"), remove("n"), update("n")], [])).toEqual([
        "create:n",
        "update:n",
        "delete:n",
      ]);
    });

    it("drops a delete of something already gone", () => {
      expect(run([remove("gone")], [])).toEqual([]);
    });
  });

  it("forgets everything on clear", () => {
    const queue = new OpQueue();
    queue.enqueue([create("a")]);
    queue.nextBatch();
    queue.enqueue([create("b")]);
    queue.clear();
    expect(queue.size).toBe(0);
  });
});

describe("createThrottle", () => {
  function setup(ms = 50) {
    const timers = [];
    let nextId = 0;
    const fake = {
      set: (fn, delay) => {
        const id = ++nextId;
        timers.push({ id, fn, delay });
        return id;
      },
      clear: (id) => {
        const at = timers.findIndex((timer) => timer.id === id);
        if (at >= 0) timers.splice(at, 1);
      },
    };
    const runs = [];
    const throttle = createThrottle(() => runs.push(runs.length), ms, fake);
    const tick = () => timers.splice(0).forEach((timer) => timer.fn());
    return { throttle, runs, tick, timers };
  }

  it("runs the first call at once", () => {
    const { throttle, runs } = setup();
    throttle.call();
    expect(runs).toHaveLength(1);
  });

  it("merges calls made during the pause into a single run at its end", () => {
    const { throttle, runs, tick } = setup();
    throttle.call();
    throttle.call();
    throttle.call();
    expect(runs).toHaveLength(1);
    tick();
    expect(runs).toHaveLength(2);
    tick(); // the pause after that run ends with nothing waiting
    throttle.call();
    expect(runs).toHaveLength(3);
  });

  it("waits the configured time", () => {
    const { throttle, timers } = setup(40);
    throttle.call();
    expect(timers[0].delay).toBe(40);
  });

  it("flush runs what is waiting immediately, and does nothing when nothing waits", () => {
    const { throttle, runs } = setup();
    throttle.flush();
    expect(runs).toHaveLength(0);
    throttle.call();
    throttle.call();
    throttle.flush();
    expect(runs).toHaveLength(2);
  });

  it("cancel forgets what is waiting", () => {
    const { throttle, runs, tick } = setup();
    throttle.call();
    throttle.call();
    throttle.cancel();
    tick();
    expect(runs).toHaveLength(1);
    throttle.call(); // usable again
    expect(runs).toHaveLength(2);
  });
});
