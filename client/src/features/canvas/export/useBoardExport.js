import { useCallback, useRef, useState } from "react";
import { toast } from "../../../store/toastStore.js";
import { exportBoardPng } from "./exportPng.js";

/**
 * The state behind the Export PNG button and its keyboard shortcut (PRD M12-01, M12-04).
 *
 *   const { run, busy, transparent, setTransparent } = useBoardExport({ engine, boardName });
 *
 * `run()` exports the board; `busy` is true meanwhile (the button says "Preparing image...") and
 * the outcome is shown as a toast: "Saved boardly-....png" or the reason it failed. Calling it
 * while an export is running does nothing.
 */
export function useBoardExport({ engine, boardName }) {
  const [busy, setBusy] = useState(false);
  const [transparent, setTransparent] = useState(false);
  const running = useRef(false);
  const latest = useRef({});
  latest.current = { engine, boardName, transparent };

  const run = useCallback(async () => {
    const { engine: current, boardName: name, transparent: clear } = latest.current;
    if (!current || running.current) return;
    running.current = true;
    setBusy(true);
    try {
      // Let the browser show "Preparing image..." before the heavy drawing starts.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const result = await exportBoardPng({
        elements: current.getElements(),
        bounds: current.exportBounds(),
        layout: current.layout,
        boardName: name,
        transparent: clear,
      });
      const notes = [];
      if (result.empty) notes.push("The board is empty, so the image is blank.");
      if (result.scaledDown)
        notes.push("The board is very large, so the image was made smaller to fit.");
      toast(`Saved ${result.filename}. ${notes.join(" ")}`.trim());
    } catch {
      toast("Could not create the image. Try again, or zoom out and export a smaller board.", {
        kind: "error",
      });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  return { run, busy, transparent, setTransparent };
}
