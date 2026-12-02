// Which workspace this person looks at: "light" (white, the default) or "dark" (black). It is a
// personal viewing choice kept in this browser only; nothing about it is saved on the board or
// sent to other people.
import { create } from "zustand";

const KEY = "boardly-canvas-mode";

function saved() {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark"; // storage blocked: just use the default
  }
}

export const useCanvasMode = create((set) => ({
  mode: saved(),
  setMode(mode) {
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      /* not saved, still works for this visit */
    }
    set({ mode });
  },
}));
