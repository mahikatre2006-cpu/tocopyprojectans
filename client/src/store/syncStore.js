import { create } from "zustand";

/**
 * How the live connection of the open board is doing, for the little status display.
 *
 *   phase       "idle" | "joining" (loading the board) | "ready" | "error"
 *   connection  "connecting" | "connected" | "reconnecting" | "offline"
 *   loaded, total  while a big board arrives in chunks: how many elements are here / expected
 *   pending     how many of your changes the server has not confirmed yet
 *   notice      a short message to show (a refused change, for example), or null
 *   error       why the board could not be opened (phase "error")
 *
 * BoardSync writes it; SyncStatus and BoardCanvas read it.
 */
const INITIAL = {
  phase: "idle",
  connection: "connecting",
  pending: 0,
  loaded: 0,
  total: 0,
  notice: null,
  error: null,
};

export const useSyncStore = create((set) => ({
  ...INITIAL,
  update: (change) => set(change),
  reset: () => set({ ...INITIAL }),
}));
