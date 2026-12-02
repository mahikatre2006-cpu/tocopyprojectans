import { useState } from "react";

const STORAGE_KEY = "boardly.hintDismissed";

// The browser may refuse storage (private windows, blocked site data): then the hint simply shows
// every time, which is harmless.
function wasDismissed() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * A one-line tip for people opening a board for the first time (PRD M13-05). Dismissing it is
 * remembered in this browser.
 */
export function OnboardingHint({ canEdit }) {
  const [visible, setVisible] = useState(() => !wasDismissed());
  if (!visible) return null;

  function dismiss() {
    setVisible(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // not remembered: fine
    }
  }

  return (
    <div className="board-hint" role="region" aria-label="Tips">
      <p>
        Press <kbd>?</kbd> for shortcuts
        {canEdit
          ? " · Drag on the board to draw"
          : " · You can look around but not change this board"}
        {" · Use Share to invite people"}
      </p>
      <button type="button" onClick={dismiss}>
        Got it
      </button>
    </div>
  );
}
