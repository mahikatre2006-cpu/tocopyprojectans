import { describe, expect, it, vi } from "vitest";
import { CursorState } from "../../src/features/presence/CursorState.js";
import { PresenceTracker } from "../../src/features/presence/PresenceTracker.js";
import { initialsOf, truncateName } from "../../src/features/presence/people.js";

describe("truncateName", () => {
  it("leaves short names alone and cuts long ones at 16 characters with an ellipsis", () => {
    expect(truncateName("Maya")).toBe("Maya");
    expect(truncateName("1234567890123456")).toBe("1234567890123456");
    expect(truncateName("12345678901234567")).toBe("123456789012345…");
    expect([...truncateName("x".repeat(40))]).toHaveLength(16);
  });

  it("counts whole characters, so an emoji is never split in half", () => {
    const name = "😀".repeat(20);
    const cut = truncateName(name);
    expect([...cut]).toHaveLength(16);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.includes("�")).toBe(false);
  });

  it("copes with missing names and trims spaces", () => {
    expect(truncateName(undefined)).toBe("");
    expect(truncateName("  Bob  ")).toBe("Bob");
  });
});

describe("initialsOf", () => {
  it.each([
    ["Maya Chen", "MC"],
    ["bob", "B"],
    ["  ada   king lovelace ", "AL"],
    ["😀 Smile", "😀S"],
    ["", "?"],
    [undefined, "?"],
  ])("%j -> %j", (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });
});

describe("CursorState", () => {
  function setup() {
    let time = 1000;
    const cursors = new CursorState({ now: () => time, idleHideMs: 5000 });
    return { cursors, advance: (ms) => (time += ms) };
  }

  it("shows a new cursor where it first appears, without gliding in from the corner", () => {
    const { cursors } = setup();
    cursors.move("u1", 300, 200);
    expect(cursors.cursors.get("u1")).toMatchObject({ x: 300, y: 200 });
  });

  it("glides toward the newest position and settles on it", () => {
    const { cursors, advance } = setup();
    cursors.move("u1", 0, 0);
    cursors.move("u1", 100, 50);
    advance(16);
    expect(cursors.step(16)).toBe(true);
    const cursor = cursors.cursors.get("u1");
    expect(cursor.x).toBeGreaterThan(0);
    expect(cursor.x).toBeLessThan(100);

    for (let i = 0; i < 20; i += 1) cursors.step(16);
    expect(cursor.x).toBe(100);
    expect(cursor.y).toBe(50);
  });

  it("covers about 95% of the distance in 60 ms, however many frames that takes", () => {
    const fast = setup();
    fast.cursors.move("u", 0, 0);
    fast.cursors.move("u", 100, 0);
    for (let i = 0; i < 6; i += 1) fast.cursors.step(10);

    const slow = setup();
    slow.cursors.move("u", 0, 0);
    slow.cursors.move("u", 100, 0);
    slow.cursors.step(60);

    expect(fast.cursors.cursors.get("u").x).toBeCloseTo(slow.cursors.cursors.get("u").x, 5);
    expect(slow.cursors.cursors.get("u").x).toBeGreaterThan(90);
  });

  it("fades out after 5 idle seconds and comes back on the next move", () => {
    const { cursors, advance } = setup();
    cursors.move("u1", 1, 1);
    expect(cursors.isVisible("u1")).toBe(true);
    advance(4900);
    expect(cursors.isVisible("u1")).toBe(true);
    advance(200);
    expect(cursors.isVisible("u1")).toBe(false);
    expect(cursors.step(16)).toBe(false); // nothing moving, nothing visible: the loop can sleep

    cursors.move("u1", 2, 2);
    expect(cursors.isVisible("u1")).toBe(true);
  });

  it("keeps the loop awake while a cursor is visible, even if it is not moving", () => {
    const { cursors } = setup();
    cursors.move("u1", 1, 1);
    expect(cursors.step(16)).toBe(true);
  });

  it("forgets a cursor when the pointer or the person leaves, and wakes listeners on every change", () => {
    const { cursors } = setup();
    const wake = vi.fn();
    const stop = cursors.subscribe(wake);

    cursors.move("u1", 1, 1);
    cursors.remove("u1");
    cursors.remove("u1"); // already gone: nothing to tell
    expect(cursors.size).toBe(0);
    expect(cursors.isVisible("u1")).toBe(false);
    expect(wake).toHaveBeenCalledTimes(2);

    cursors.clear();
    expect(wake).toHaveBeenCalledTimes(3);
    stop();
    cursors.move("u2", 0, 0);
    expect(wake).toHaveBeenCalledTimes(3);
  });

  it("tracks many people at once independently", () => {
    const { cursors } = setup();
    for (let i = 0; i < 20; i += 1) cursors.move(`u${i}`, i * 10, i);
    cursors.remove("u3");
    expect(cursors.size).toBe(19);
    expect(cursors.cursors.get("u7")).toMatchObject({ x: 70, y: 7 });
  });
});

describe("PresenceTracker", () => {
  /** A fake presence store and manual timers, so toasts can be watched and expired by hand. */
  function setup() {
    let state = { you: null, people: [], toasts: [] };
    const store = {
      getState: () => ({
        ...state,
        update: (change) => (state = { ...state, ...change }),
        reset: () => (state = { you: null, people: [], toasts: [] }),
      }),
    };
    const timers = [];
    let nextId = 0;
    const fake = {
      set: (fn, ms) => {
        const id = ++nextId;
        timers.push({ id, fn, ms });
        return id;
      },
      clear: (id) => {
        const at = timers.findIndex((timer) => timer.id === id);
        if (at >= 0) timers.splice(at, 1);
      },
    };
    let time = 0;
    const tracker = new PresenceTracker({ store, timers: fake, now: () => time });
    return {
      tracker,
      get: () => store.getState(),
      texts: () => store.getState().toasts.map((toast) => toast.text),
      advance: (ms) => (time += ms),
      expireAll: () => [...timers].forEach((timer) => timer.fn()),
      timers,
    };
  }

  const person = (id, name = `User ${id}`, role = "editor") => ({
    userId: id,
    displayName: name,
    color: "#FF6B6B",
    role,
    connections: 1,
  });
  const me = { userId: "me", displayName: "Me", color: "#38D9A9" };

  it("lists everyone with you first, and shows no toasts for people who were already there", () => {
    const { tracker, get, texts } = setup();
    tracker.reset(me, [person("a"), { ...person("me", "Me", "owner") }, person("b")]);
    expect(get().people.map((p) => p.userId)).toEqual(["me", "a", "b"]);
    expect(get().you).toEqual(me);
    expect(texts()).toEqual([]);
  });

  it("adds a newcomer with a toast, and ignores a repeat of someone already listed", () => {
    const { tracker, get, texts } = setup();
    tracker.reset(me, [person("me")]);
    tracker.joined(person("a", "Alex"));
    expect(get().people).toHaveLength(2);
    expect(texts()).toEqual(["Alex joined"]);

    tracker.joined(person("a", "Alex", "viewer")); // same person again: updated, not announced twice
    expect(get().people).toHaveLength(2);
    expect(get().people[1].role).toBe("viewer");
    expect(texts()).toEqual(["Alex joined"]);
  });

  it("removes someone who leaves, with a toast, and returns who it was", () => {
    const { tracker, get, texts } = setup();
    tracker.reset(me, [person("me"), person("a", "Alex")]);
    const gone = tracker.left("a");
    expect(gone.displayName).toBe("Alex");
    expect(get().people.map((p) => p.userId)).toEqual(["me"]);
    expect(texts()).toEqual(["Alex left"]);
    expect(tracker.left("a")).toBeUndefined(); // already gone: no second toast
    expect(texts()).toHaveLength(1);
  });

  it("changes a role in the list", () => {
    const { tracker, get } = setup();
    tracker.reset(me, [person("me"), person("a")]);
    tracker.role("a", "viewer");
    expect(get().people.find((p) => p.userId === "a").role).toBe("viewer");
  });

  it("shortens long names in toasts", () => {
    const { tracker, texts } = setup();
    tracker.reset(me, []);
    tracker.joined(person("a", "A very very long display name"));
    expect(texts()[0]).toBe("A very very lon… joined");
  });

  it("lets toasts fade away after a few seconds", () => {
    const { tracker, texts, expireAll } = setup();
    tracker.reset(me, []);
    tracker.joined(person("a"));
    expect(texts()).toHaveLength(1);
    expireAll();
    expect(texts()).toEqual([]);
  });

  it("replaces a crowd of arrivals within five seconds with one summary toast", () => {
    const { tracker, texts, advance } = setup();
    tracker.reset(me, []);
    for (let i = 0; i < 3; i += 1) {
      tracker.joined(person(`p${i}`, `Person ${i}`));
      advance(500);
    }
    expect(texts()).toHaveLength(3);

    tracker.joined(person("p3", "Person 3"));
    expect(texts()).toEqual(["4 people joined"]);
    advance(500);
    tracker.joined(person("p4", "Person 4"));
    expect(texts()).toEqual(["5 people joined"]);
  });

  it("counts arrivals and departures separately, and starts afresh after the window", () => {
    const { tracker, texts, advance, expireAll } = setup();
    tracker.reset(me, [person("x1"), person("x2"), person("x3"), person("x4")]);
    for (const id of ["x1", "x2", "x3", "x4"]) tracker.left(id);
    expect(texts()).toEqual(["4 people left"]);

    tracker.joined(person("a", "Alex")); // a different kind: its own count
    expect(texts()).toContain("Alex joined");

    expireAll();
    advance(6000);
    tracker.joined(person("b", "Bea"));
    expect(texts()).toEqual(["Bea joined"]);
  });

  it("clears its timers and the store when it is destroyed", () => {
    const { tracker, get, timers } = setup();
    tracker.reset(me, [person("me")]);
    tracker.joined(person("a"));
    tracker.destroy();
    expect(timers).toHaveLength(0);
    expect(get().people).toEqual([]);
    expect(get().toasts).toEqual([]);
  });
});
