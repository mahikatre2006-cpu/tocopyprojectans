import { create } from "zustand";

/**
 * Short messages that appear and go away by themselves (PRD M13-04): "Board created",
 * "Link copied", "Export saved". They are announced politely to screen readers and stay for 6
 * seconds; hovering or focusing one pauses the countdown so it can be read (and dismissed).
 *
 *   import { toast } from "../store/toastStore.js";
 *   toast("Link copied");
 *   toast("Could not save", { kind: "error" });
 *
 * The Toaster component shows them; this store only keeps the list and the timers.
 */
export const TOAST_MS = 6_000;
const MAX_TOASTS = 4; // more than this at once and the oldest is dropped

let counter = 0;
const timers = new Map(); // id -> timeout handle

export const useToastStore = create((set, get) => ({
  toasts: [], // [{ id, text, kind: "info" | "error" }]

  show(text, { kind = "info", ms = TOAST_MS } = {}) {
    counter += 1;
    const id = counter;
    const toasts = [...get().toasts, { id, text: String(text), kind }].slice(-MAX_TOASTS);
    for (const gone of get().toasts)
      if (!toasts.some((t) => t.id === gone.id)) clearTimeout(timers.get(gone.id));
    set({ toasts });
    timers.set(
      id,
      setTimeout(() => get().dismiss(id), ms),
    );
    return id;
  },

  dismiss(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },

  /** Stop the countdown while somebody is reading the message. */
  pause(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
  },

  /** Start a fresh countdown (the pointer or focus left the message). */
  resume(id, ms = TOAST_MS) {
    if (!get().toasts.some((t) => t.id === id) || timers.has(id)) return;
    timers.set(
      id,
      setTimeout(() => get().dismiss(id), ms),
    );
  },

  clear() {
    for (const handle of timers.values()) clearTimeout(handle);
    timers.clear();
    set({ toasts: [] });
  },
}));

/** Show a toast from anywhere (no hook needed). */
export const toast = (text, options) => useToastStore.getState().show(text, options);
