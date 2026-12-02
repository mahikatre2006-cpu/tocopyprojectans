import { MAX_TEXT_CHARS } from "@boardly/shared";
import { useEffect, useRef, useState } from "react";
import { useCanvasUi } from "../../store/canvasUi.js";
import { CANVAS_THEME, FONT_FAMILY, ink, LINE_HEIGHT } from "./engine/theme.js";
import { NOTE_PADDING } from "./engine/renderers.js";
import { commitEdit } from "./tools/editing.js";

const SHOW_COUNTER_FROM = 900; // show "n / 1000" once the text gets this long
const MIN_NOTE_FONT_PX = 10; // when zoomed far out, the box keeps readable text even if the board's does not fit

/**
 * The box that floats over the board while text or a sticky note is typed. It sits exactly where
 * the element is (or will be) on the board, with the same font size scaled by the zoom.
 * Text grows as you type; a note keeps its size and scrolls if the text is longer.
 *
 * It finishes (saves) when it loses focus, on Esc, or on Ctrl+Enter.
 */
export function TextEditor({ engine, store }) {
  const edit = useCanvasUi((state) => state.textEdit);
  // `session` changes every time the box opens, so every opening starts a clean box.
  return edit ? <TextBox key={edit.session} edit={edit} engine={engine} store={store} /> : null;
}

function TextBox({ edit, engine, store }) {
  const areaRef = useRef(null);
  const finishedRef = useRef(false); // the box must save exactly once
  const [text, setText] = useState(edit.text);
  const [, redraw] = useState(0);
  const isNote = edit.kind === "note";

  // Follow pan and zoom: the box stays glued to its spot on the board.
  useEffect(() => engine.on("viewport", () => redraw((n) => n + 1)), [engine]);

  // While editing an existing element, hide it on the canvas (the box shows it instead).
  useEffect(() => {
    if (edit.id) engine.setHidden([edit.id]);
    return () => engine.setHidden([]);
  }, [engine, edit.id]);

  // If the element is deleted while the box is open (another person removed it), close without saving.
  useEffect(() => {
    if (!edit.id) return undefined;
    return store.subscribe((change) => {
      if (change.removed.includes(edit.id) || change.reset) {
        if (!store.has(edit.id)) {
          finishedRef.current = true;
          useCanvasUi.getState().closeTextEdit();
        }
      }
    });
  }, [store, edit.id]);

  useEffect(() => {
    const area = areaRef.current;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }, []);

  function finish(escaped) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    commitEdit(store, edit, text, { escaped }); // before closing, so the saved text is on the canvas first
    useCanvasUi.getState().closeTextEdit();
  }

  const { zoom } = engine.getViewport();
  const origin = engine.worldToScreen({ x: edit.x, y: edit.y });

  const shared = {
    position: "absolute",
    left: origin.x,
    top: origin.y,
    margin: 0,
    border: "none",
    resize: "none",
  };

  let boxStyle;
  if (isNote) {
    const fontPx = Math.max(MIN_NOTE_FONT_PX, edit.fontSize * zoom);
    boxStyle = {
      ...shared,
      boxSizing: "border-box",
      width: edit.w * zoom,
      height: edit.h * zoom,
      padding: NOTE_PADDING * zoom,
      background: edit.color,
      color: CANVAS_THEME.noteText,
      caretColor: CANVAS_THEME.noteText,
      boxShadow: `0 ${4 * zoom}px 0 ${CANVAS_THEME.noteShadow}`,
      outline: "2px solid #13A8FF",
      font: `${fontPx}px/${LINE_HEIGHT} ${FONT_FAMILY}`,
      overflowY: "auto",
    };
  } else {
    const layout = engine.layout.layout(edit.fontSize, text || " ", edit.w);
    const fontPx = edit.fontSize * zoom;
    boxStyle = {
      ...shared,
      width: Math.max(40, (edit.w ?? layout.width) * zoom + fontPx),
      height: Math.max(layout.height, edit.fontSize * LINE_HEIGHT) * zoom,
      padding: 0,
      outline: "1px dashed #13A8FF",
      outlineOffset: 3,
      background: "transparent",
      color: ink(edit.color),
      caretColor: ink(edit.color),
      font: `${fontPx}px/${edit.fontSize * LINE_HEIGHT * zoom}px ${FONT_FAMILY}`,
      overflow: "hidden",
    };
  }

  return (
    <>
      <textarea
        ref={areaRef}
        aria-label={isNote ? "Sticky note text" : "Text"}
        value={text}
        maxLength={MAX_TEXT_CHARS}
        wrap={isNote || edit.w ? "soft" : "off"}
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => finish(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return; // an input method (IME) is still composing
          if (event.key === "Escape") {
            event.preventDefault();
            finish(true);
          } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            finish(false);
          }
        }}
        style={boxStyle}
      />
      {text.length >= SHOW_COUNTER_FROM && (
        <div
          role="status"
          style={{ position: "absolute", left: origin.x, top: origin.y - 22, fontSize: 12 }}
        >
          {text.length} / {MAX_TEXT_CHARS}
        </div>
      )}
    </>
  );
}
