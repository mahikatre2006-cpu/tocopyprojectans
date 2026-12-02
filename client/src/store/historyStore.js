import { create } from "zustand";

/**
 * What the Undo and Redo buttons need to know (PRD M11-07): the name of the step each would
 * take, or null when there is nothing to undo / redo. History writes it; the Toolbar reads it.
 */
const INITIAL = { undoLabel: null, redoLabel: null };

export const useHistoryStore = create((set) => ({
  ...INITIAL,
  update: (change) => set(change),
  reset: () => set({ ...INITIAL }),
}));
