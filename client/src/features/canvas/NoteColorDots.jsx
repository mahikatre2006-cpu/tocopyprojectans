import { NOTE_COLORS } from "@boardly/shared";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useCanvasUi } from "../../store/canvasUi.js";

/**
 * A row of seven colour dots that floats just above the selected sticky note, for changing its
 * colour without going to the style panel. It follows the note when you pan, zoom or move it.
 * `onPick(color)` does the actual change (ToolController.applyStyle).
 */
export function NoteColorDots({ engine, store, onPick }) {
  const selection = useCanvasUi((state) => state.selection);
  const canEdit = useCanvasUi((state) => state.canEdit);
  const typing = useCanvasUi((state) => state.textEdit !== null);
  const [, redraw] = useState(0);

  useEffect(() => engine.on("viewport", () => redraw((n) => n + 1)), [engine]);
  useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.version,
  );

  const note = selection.length === 1 ? store.get(selection[0]) : null;
  if (!canEdit || typing || note?.type !== "note") return null;

  const origin = engine.worldToScreen({ x: note.data.x, y: note.data.y });
  return (
    <div
      role="group"
      aria-label="Colour of this note"
      style={{
        position: "absolute",
        left: Math.max(4, origin.x),
        top: Math.max(4, origin.y - 30),
        display: "flex",
        gap: 4,
        padding: 3,
        background: "#000000",
        border: "1px solid #444",
      }}
    >
      {NOTE_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={`Note colour ${color}`}
          aria-pressed={note.data.color === color}
          title={color}
          onClick={() => onPick(color)}
          style={{
            width: 20,
            height: 20,
            padding: 0,
            background: color,
            border: "1px solid #888",
            outline: note.data.color === color ? "2px solid #13A8FF" : "none",
            outlineOffset: 1,
          }}
        />
      ))}
    </div>
  );
}
