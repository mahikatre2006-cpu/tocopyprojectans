import { hexColorSchema, NOTE_COLORS } from "@boardly/shared";
import { useState, useSyncExternalStore } from "react";
import { useCanvasUi } from "../../store/canvasUi.js";
import { useCanvasMode } from "./canvasMode.js";
import { inkIn } from "./engine/theme.js";
import { FONT_SIZE_PRESETS, INK_COLORS, WIDTH_PRESETS } from "./palette.js";
import { kindOfElement, styleOfElement, visibleStyleFields } from "./styleMapping.js";

const WIDTH_NAMES = { 2: "S", 4: "M", 8: "L", 14: "XL" };

/** A colour chosen by typing: only a complete #RRGGBB is passed on. */
function HexInput({ value, onChange, label }) {
  const [typed, setTyped] = useState(null); // what is being typed, or null when showing `value`

  return (
    <input
      type="text"
      aria-label={label}
      size={7}
      maxLength={7}
      spellCheck={false}
      value={typed ?? value}
      onChange={(event) => {
        setTyped(event.target.value);
        if (hexColorSchema.safeParse(event.target.value).success)
          onChange(event.target.value.toUpperCase());
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

/**
 * Colour buttons. `colors` is the list to offer; `custom` adds a free colour picker and hex box
 * (not for sticky notes, which only have their own seven colours).
 */
function Swatches({ value, onPick, label, colors = INK_COLORS, custom = true }) {
  const mode = useCanvasMode((state) => state.mode);
  const isInk = colors === INK_COLORS; // sticky-note colours are painted as they are
  return (
    <div
      role="group"
      aria-label={label}
      style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}
    >
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={color}
          aria-pressed={value?.toUpperCase() === color}
          title={color}
          onClick={() => onPick(color)}
          style={{
            width: 24,
            height: 24,
            background: isInk ? inkIn(mode, color) : color,
            border: "1px solid #888",
            outline: value?.toUpperCase() === color ? "2px solid #13A8FF" : "none",
            outlineOffset: 1,
          }}
        />
      ))}
      {custom && (
        <>
          <input
            type="color"
            aria-label={`${label} - pick any colour`}
            value={/^#[0-9a-f]{6}$/i.test(value ?? "") ? value : "#ffffff"}
            onChange={(event) => onPick(event.target.value.toUpperCase())}
          />
          <HexInput label={`${label} - hex code`} value={value ?? ""} onChange={onPick} />
        </>
      )}
    </div>
  );
}

/**
 * Colour, line width, opacity, fill and font size. Which of them show depends on the tool, or on
 * the selected element if there is one. With a selection it changes that element; without one it
 * sets what NEW elements look like. `onChange(change)` does the actual work (ToolController.applyStyle).
 */
export function StylePanel({ store, onChange }) {
  const activeTool = useCanvasUi((state) => state.activeTool);
  const selection = useCanvasUi((state) => state.selection);
  const defaults = useCanvasUi((state) => state.style);
  const canEdit = useCanvasUi((state) => state.canEdit);

  // Re-render when the selected element itself changes (for example its colour).
  useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.version,
  );

  if (!canEdit) return null;

  const selected = selection.length > 0 ? store.get(selection[0]) : null;
  const kind = selected ? kindOfElement(selected) : activeTool;
  const fields = visibleStyleFields(kind, !selected);
  const current = selected ? { ...defaults, ...styleOfElement(selected) } : defaults;

  if (!Object.values(fields).some(Boolean)) {
    return activeTool === "select" ? <p>Select something to change its style.</p> : null;
  }

  return (
    <fieldset style={{ display: "grid", gap: 8 }}>
      <legend>{selected ? "Style of selected element" : "Style for new elements"}</legend>

      {fields.color && (
        <div>
          Colour
          <Swatches label="Colour" value={current.color} onPick={(color) => onChange({ color })} />
        </div>
      )}

      {fields.noteColor && (
        <div>
          Note colour
          <Swatches
            label="Note colour"
            colors={NOTE_COLORS}
            custom={false}
            value={current.noteColor}
            onPick={(noteColor) => onChange({ noteColor })}
          />
        </div>
      )}

      {fields.fill && (
        <div>
          Fill
          <button
            type="button"
            aria-pressed={current.fill === null}
            onClick={() => onChange({ fill: null })}
          >
            No fill
          </button>
          <Swatches label="Fill" value={current.fill} onPick={(fill) => onChange({ fill })} />
        </div>
      )}

      {fields.width && (
        <div>
          Width{" "}
          {WIDTH_PRESETS.map((width) => (
            <button
              key={width}
              type="button"
              aria-pressed={current.width === width}
              title={`${width} units`}
              onClick={() => onChange({ width })}
            >
              {WIDTH_NAMES[width]}
            </button>
          ))}{" "}
          <input
            type="range"
            min={1}
            max={24}
            step={1}
            aria-label="Line width"
            value={current.width}
            onChange={(event) => onChange({ width: Number(event.target.value) })}
          />{" "}
          {current.width}
        </div>
      )}

      {fields.opacity && (
        <div>
          Opacity{" "}
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            aria-label="Opacity"
            value={Math.round((current.opacity ?? 1) * 100)}
            onChange={(event) => onChange({ opacity: Number(event.target.value) / 100 })}
          />{" "}
          {Math.round((current.opacity ?? 1) * 100)}%
        </div>
      )}

      {fields.fontSize && (
        <div>
          Text size{" "}
          {FONT_SIZE_PRESETS.map((fontSize) => (
            <button
              key={fontSize}
              type="button"
              aria-pressed={current.fontSize === fontSize}
              onClick={() => onChange({ fontSize })}
            >
              {fontSize}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
