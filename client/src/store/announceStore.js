import { create } from "zustand";

/**
 * Things that are spoken to screen-reader users but need no visible message: "Selected: Sticky
 * note "Idea" (3 of 12)", "Undid: Move note", "Alex added a sticky note" (PRD M13-06).
 *
 * `announce(text)` replaces the message; the Announcer component renders it in a polite live
 * region. The counter makes announcing the SAME text twice in a row still count as a change.
 */
export const useAnnounceStore = create((set) => ({
  message: "",
  count: 0,
  announce: (text) => set((state) => ({ message: String(text), count: state.count + 1 })),
}));

export const announce = (text) => useAnnounceStore.getState().announce(text);
