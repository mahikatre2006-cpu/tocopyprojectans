import { realTimers } from "../../../lib/timers.js";
import { truncateName } from "../../presence/people.js";

const QUIET_MS = 1_500; // wait for a burst of changes to settle before speaking
const MIN_GAP_MS = 3_000; // never speak more often than this (PRD M13-06: rate-limited)

const THING_NAMES = { note: "a sticky note", text: "some text", stroke: "a drawing" };
const SHAPE_NAMES = {
  rect: "a rectangle",
  ellipse: "an ellipse",
  line: "a line",
  arrow: "an arrow",
};

function thingName(op) {
  if (op.type === "shape") return SHAPE_NAMES[op.data?.kind] ?? "a shape";
  return THING_NAMES[op.type] ?? "an item";
}

const plural = (n, one) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

/**
 * Tells screen-reader users what other people do on the board ("Alex added a sticky note")
 * without flooding them while someone draws (PRD M13-06).
 *
 * Changes are collected per person; once things have been quiet for a moment they are summed up
 * in one short sentence, and never more often than every 3 seconds.
 *
 *   announcer.add({ by, ops })   ops as in ops:applied
 * Options: nameOf(userId) -> display name, say(text), and now / timers for tests.
 */
export class RemoteAnnouncer {
  constructor({ nameOf, say, now = Date.now, timers = realTimers }) {
    this.nameOf = nameOf;
    this.say = say;
    this.now = now;
    this.timers = timers;
    this.tally = new Map(); // userId -> { created: [name...], changed: n, deleted: n }
    this.timer = null;
    this.lastSpoken = 0;
  }

  add({ by, ops }) {
    const entry = this.tally.get(by) ?? { created: [], changed: 0, deleted: 0 };
    for (const op of ops) {
      if (op.kind === "create") entry.created.push(thingName(op));
      else if (op.kind === "update") entry.changed += 1;
      else if (op.kind === "delete") entry.deleted += 1;
    }
    this.tally.set(by, entry);

    // Speak when it has been quiet for a moment, but not sooner than the minimum gap.
    const due = Math.max(this.now() + QUIET_MS, this.lastSpoken + MIN_GAP_MS);
    this.timers.clear(this.timer);
    this.timer = this.timers.set(() => this.flush(), Math.max(0, due - this.now()));
  }

  /** Describe what each person did, in one sentence per person. */
  describe() {
    const sentences = [];
    for (const [by, entry] of this.tally) {
      const name = truncateName(this.nameOf(by) ?? "Someone");
      const parts = [];
      if (entry.created.length === 1) parts.push(`added ${entry.created[0]}`);
      else if (entry.created.length > 1) parts.push(`added ${entry.created.length} items`);
      // A change is only worth a mention when nothing was added (a new item is often followed by its own tweaks).
      if (entry.changed > 0 && entry.created.length === 0)
        parts.push(`changed ${plural(entry.changed, "item")}`);
      if (entry.deleted > 0) parts.push(`deleted ${plural(entry.deleted, "item")}`);
      if (parts.length > 0) sentences.push(`${name} ${parts.join(" and ")}.`);
    }
    return sentences.join(" ");
  }

  flush() {
    this.timer = null;
    const text = this.describe();
    this.tally.clear();
    if (!text) return;
    this.lastSpoken = this.now();
    this.say(text);
  }

  destroy() {
    this.timers.clear(this.timer);
    this.timer = null;
    this.tally.clear();
  }
}
