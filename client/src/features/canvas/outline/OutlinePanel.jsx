import { useEffect, useRef, useState } from "react";
import { useCanvasUi } from "../../../store/canvasUi.js";
import { compareElements } from "../engine/geometry.js";
import { editorFor, isEditable } from "../tools/editing.js";
import { describeElement } from "./describeElement.js";

const MAX_ITEMS = 300; // a list longer than this is no use to read; the rest is reachable with Tab
const REFRESH_MS = 250; // the list is rebuilt at most this often while people draw

/**
 * A list of everything on the board, in words (PRD M13-06) - the screen-reader-friendly mirror of
 * the canvas, and a way to reach any element with the keyboard.
 *
 *   Up / Down / Home / End   move through the list (it is one tab stop)
 *   Enter or Space           select the item and bring it into view
 *   E or F2                  edit its text (text and notes)
 *   Delete / Backspace       delete it
 *
 * `onSelect(id)` selects an element on the board; `store` is the ElementStore.
 */
export function OutlinePanel({ store, onSelect, canEdit, onClose }) {
  const selection = useCanvasUi((state) => state.selection);
  const [elements, setElements] = useState(() => store.list().sort(compareElements));
  const [focusId, setFocusId] = useState(null);
  const list = useRef(null);

  // Rebuild the list when the board changes, but not more often than every 250 ms.
  useEffect(() => {
    let timer = null;
    const refresh = () => {
      timer = null;
      setElements(store.list().sort(compareElements));
    };
    const stop = store.subscribe(() => {
      if (timer === null) timer = setTimeout(refresh, REFRESH_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [store]);

  const shown = elements.slice(0, MAX_ITEMS);
  const selectedId = selection[0];
  // One tab stop: the item that has focus, else the selected one, else the first.
  const stopId = shown.some((e) => e.id === focusId)
    ? focusId
    : shown.some((e) => e.id === selectedId)
      ? selectedId
      : shown[0]?.id;

  const focusItem = (id) => list.current?.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();

  function onKeyDown(event) {
    const ids = shown.map((element) => element.id);
    const at = ids.indexOf(event.target.dataset?.id);
    if (at === -1) return;
    const element = shown[at];

    const move = (index) => {
      event.preventDefault();
      focusItem(ids[Math.max(0, Math.min(ids.length - 1, index))]);
    };
    if (event.key === "ArrowDown") return move(at + 1);
    if (event.key === "ArrowUp") return move(at - 1);
    if (event.key === "Home") return move(0);
    if (event.key === "End") return move(ids.length - 1);

    if (!canEdit) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      store.apply([{ kind: "delete", id: element.id }]);
      // The list refreshes a moment later; keep the keyboard where it was.
      setTimeout(() => focusItem(ids[at + 1] ?? ids[at - 1] ?? ""), REFRESH_MS + 50);
    } else if ((event.key === "e" || event.key === "F2") && isEditable(element)) {
      event.preventDefault();
      onSelect(element.id);
      useCanvasUi.getState().openTextEdit(editorFor(element));
    }
  }

  return (
    <section className="outline-panel" aria-label="Outline of the board">
      <h2 style={{ fontSize: "1rem" }}>
        Outline <small>({elements.length} items)</small>
      </h2>
      {elements.length === 0 ? (
        <p>The board is empty.</p>
      ) : (
        <ul ref={list} role="list" onKeyDown={onKeyDown}>
          {shown.map((element) => (
            <li key={element.id}>
              <button
                type="button"
                data-id={element.id}
                tabIndex={element.id === stopId ? 0 : -1}
                aria-current={element.id === selectedId ? "true" : undefined}
                onFocus={() => setFocusId(element.id)}
                onClick={() => onSelect(element.id)}
              >
                {describeElement(element)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {elements.length > MAX_ITEMS && (
        <p>
          Showing the first {MAX_ITEMS} of {elements.length.toLocaleString()}. Use Tab on the board
          to reach the rest.
        </p>
      )}
      <p>
        <button type="button" onClick={onClose}>
          Close outline
        </button>
      </p>
    </section>
  );
}
