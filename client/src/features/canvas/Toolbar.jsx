import {
  Eraser,
  Hand,
  MousePointer2,
  Pen,
  Circle,
  Minus,
  Redo2,
  Square,
  StickyNote,
  Type,
  Undo2,
  ArrowUpRight,
} from "lucide-react";
import { useRef, useState } from "react";
import { useCanvasUi } from "../../store/canvasUi.js";
import { useHistoryStore } from "../../store/historyStore.js";
import { TOOLS, toolEditsBoard } from "./tools/toolInfo.js";

// One small picture above each tool name (the name stays as text, so screen readers read it as before).
const ICONS = {
  select: MousePointer2,
  pen: Pen,
  rect: Square,
  ellipse: Circle,
  line: Minus,
  arrow: ArrowUpRight,
  text: Type,
  note: StickyNote,
  eraser: Eraser,
  hand: Hand,
  undo: Undo2,
  redo: Redo2,
};

/**
 * The tool buttons, then Undo and Redo (they say what they would undo: "Undo: Move note").
 * Viewers can only use the Hand: the other buttons are disabled and say why.
 *
 * It is ONE keyboard stop (PRD M13-06, "roving tabindex"): Tab enters the toolbar on the current
 * button, the arrow keys move between buttons (Home and End jump to the ends), and Tab leaves it.
 * Each button shows a small icon above its name.
 */
export function Toolbar({ onUndo, onRedo }) {
  const activeTool = useCanvasUi((state) => state.activeTool);
  const canEdit = useCanvasUi((state) => state.canEdit);
  const setTool = useCanvasUi((state) => state.setTool);
  const undoLabel = useHistoryStore((state) => state.undoLabel);
  const redoLabel = useHistoryStore((state) => state.redoLabel);
  const bottomBar = true; // always one horizontal row: the top ribbon on desktop, the bottom bar on tablets
  const container = useRef(null);
  const [rover, setRover] = useState(null); // the button that holds the single tab stop

  const buttons = [
    ...TOOLS.map((tool) => ({
      key: tool.id,
      label: (
        <>
          {tool.label} <small>{tool.key}</small>
        </>
      ),
      name: tool.label,
      disabled: !canEdit && toolEditsBoard(tool.id),
      title:
        !canEdit && toolEditsBoard(tool.id) ? "View-only access" : `${tool.label} (${tool.key})`,
      pressed: tool.id === activeTool,
      shortcut: tool.key,
      onClick: () => setTool(tool.id),
    })),
    {
      key: "undo",
      label: "Undo",
      disabled: !canEdit || !undoLabel,
      title: !canEdit
        ? "View-only access"
        : undoLabel
          ? `Undo: ${undoLabel} (Ctrl+Z)`
          : "Nothing to undo",
      shortcut: "Control+Z Meta+Z",
      onClick: onUndo,
    },
    {
      key: "redo",
      label: "Redo",
      disabled: !canEdit || !redoLabel,
      title: !canEdit
        ? "View-only access"
        : redoLabel
          ? `Redo: ${redoLabel} (Ctrl+Shift+Z)`
          : "Nothing to redo",
      shortcut: "Control+Shift+Z Control+Y Meta+Shift+Z",
      onClick: onRedo,
    },
  ];

  const renderIcon = (key) => {
    const Icon = ICONS[key];
    return Icon ? <Icon size={20} strokeWidth={2} aria-hidden="true" /> : null;
  };

  // The tab stop goes to the last button that had focus; if that one is disabled now, to the
  // active tool, else to the first enabled button - there must always be exactly one.
  const enabled = buttons.filter((button) => !button.disabled).map((button) => button.key);
  const stop = enabled.includes(rover)
    ? rover
    : enabled.includes(activeTool)
      ? activeTool
      : enabled[0];

  function moveFocus(event) {
    const keys = { next: ["ArrowRight", "ArrowDown"], previous: ["ArrowLeft", "ArrowUp"] };
    const at = enabled.indexOf(document.activeElement?.dataset?.key);
    let target = null;
    if (keys.next.includes(event.key)) target = enabled[(at + 1) % enabled.length];
    else if (keys.previous.includes(event.key)) {
      target = enabled[(at - 1 + enabled.length) % enabled.length];
    } else if (event.key === "Home") target = enabled[0];
    else if (event.key === "End") target = enabled.at(-1);
    if (!target) return;

    event.preventDefault();
    container.current?.querySelector(`[data-key="${target}"]`)?.focus();
  }

  return (
    <div
      ref={container}
      role="toolbar"
      aria-label="Drawing tools"
      aria-orientation={bottomBar ? "horizontal" : "vertical"}
      onKeyDown={moveFocus}
      style={{ display: "flex", flexWrap: "wrap", gap: 4 }}
    >
      {buttons.map((button) => (
        <button
          key={button.key}
          type="button"
          data-key={button.key}
          tabIndex={button.key === stop ? 0 : -1}
          aria-pressed={button.pressed}
          aria-keyshortcuts={button.shortcut}
          disabled={button.disabled}
          title={button.title}
          onFocus={() => setRover(button.key)}
          onClick={button.onClick}
        >
          {renderIcon(button.key)}
          <span>{button.label}</span>
        </button>
      ))}
    </div>
  );
}
