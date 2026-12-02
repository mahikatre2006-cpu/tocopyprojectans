import { create } from "zustand";

/**
 * Who is on the open board right now (PRD M9-01).
 *
 *   you      { userId, displayName, color } - this browser's person, or null before the board is open
 *   people   everyone online, including you: [{ userId, displayName, color, role, connections }]
 *   toasts   the short "Alex joined" messages on screen: [{ id, text }]
 *
 * PresenceTracker writes it from what the server says; PresenceBar and PresenceToasts read it.
 * Only a display name and a colour are ever shared about a person - never an e-mail address.
 */
const INITIAL = { you: null, people: [], toasts: [] };

export const usePresenceStore = create((set) => ({
  ...INITIAL,
  update: (change) => set(change),
  reset: () => set({ ...INITIAL }),
}));
