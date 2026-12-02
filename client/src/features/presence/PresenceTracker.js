import { realTimers } from "../../lib/timers.js";
import { truncateName } from "./people.js";

const TOAST_LIFETIME_MS = 4_000;
const BUNCH_WINDOW_MS = 5_000; // arrivals/departures within this long count as "at once"
const MAX_SEPARATE_TOASTS = 3; // more than this in the window become ONE summary toast

/**
 * Keeps the list of people on the board and the "Alex joined / Alex left" toasts (PRD M9-01, M9-07).
 *
 * BoardSync calls it with what the server says:
 *   reset(you, people)   the board was (re)loaded: here is everyone. Shows no toasts.
 *   joined(person)       someone arrived      left(userId)     someone's last tab closed
 *   role(userId, role)   someone's role changed
 *
 * Toasts are subtle and aggregated: up to three separate ones, and when more people than that join
 * (or leave) within 5 seconds they are replaced by one "5 people joined".
 * `store` is the presence store (anything with getState().update); tests pass a fake.
 */
export class PresenceTracker {
  constructor({ store, timers = realTimers, now = Date.now }) {
    this.store = store;
    this.timers = timers;
    this.now = now;
    this.recent = { joined: [], left: [] }; // [{ time, id }] of toasts made lately
    this.expiry = new Map(); // toast id -> timer
    this.counter = 0;
  }

  get people() {
    return this.store.getState().people;
  }

  reset(you, people) {
    // You come first in the list; the server's order is kept for everyone else.
    const mine = people.filter((person) => person.userId === you?.userId);
    const others = people.filter((person) => person.userId !== you?.userId);
    this.store.getState().update({ you, people: [...mine, ...others] });
  }

  joined(person) {
    const known = this.people.some((existing) => existing.userId === person.userId);
    const people = known
      ? this.people.map((existing) => (existing.userId === person.userId ? person : existing))
      : [...this.people, person];
    this.store.getState().update({ people });
    if (!known) this.announce("joined", person.displayName);
  }

  /** Returns the person who left (or undefined if we did not know them). */
  left(userId) {
    const person = this.people.find((existing) => existing.userId === userId);
    if (!person) return undefined;
    this.store.getState().update({ people: this.people.filter((p) => p.userId !== userId) });
    this.announce("left", person.displayName);
    return person;
  }

  role(userId, role) {
    this.store.getState().update({
      people: this.people.map((person) =>
        person.userId === userId ? { ...person, role } : person,
      ),
    });
  }

  // --- toasts -------------------------------------------------------------------------------------

  announce(kind, name) {
    const time = this.now();
    this.counter += 1;
    const id = `${kind}-${this.counter}`;
    const recent = this.recent[kind].filter((entry) => time - entry.time < BUNCH_WINDOW_MS);
    recent.push({ time, id });
    this.recent[kind] = recent;

    if (recent.length <= MAX_SEPARATE_TOASTS) {
      this.showToast(id, `${truncateName(name)} ${kind}`);
      return;
    }
    // Too many at once: swap the separate toasts for a single summary.
    const summaryId = `${kind}-summary`;
    this.dropToasts(recent.map((entry) => entry.id));
    this.showToast(summaryId, `${recent.length} people ${kind}`);
  }

  showToast(id, text) {
    const { toasts, update } = this.store.getState();
    update({ toasts: [...toasts.filter((toast) => toast.id !== id), { id, text }] });
    this.timers.clear(this.expiry.get(id));
    this.expiry.set(
      id,
      this.timers.set(() => this.dropToasts([id]), TOAST_LIFETIME_MS),
    );
  }

  dropToasts(ids) {
    for (const id of ids) {
      this.timers.clear(this.expiry.get(id));
      this.expiry.delete(id);
    }
    const { toasts, update } = this.store.getState();
    update({ toasts: toasts.filter((toast) => !ids.includes(toast.id)) });
  }

  destroy() {
    for (const timer of this.expiry.values()) this.timers.clear(timer);
    this.expiry.clear();
    this.store.getState().reset();
  }
}
