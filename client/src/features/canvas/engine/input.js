// Turns mouse, touch, pen and keyboard input on the canvas into engine actions:
//   - panning (Space + drag, middle mouse button, the Hand tool, two-finger drag, scroll wheel)
//   - zooming (Ctrl/Cmd + wheel, trackpad pinch, two-finger pinch, + / - / 0 / 1 keys)
//   - "pointer" events with positions in WORLD coordinates, for the drawing tools (module M6)
//
// Only Pointer Events are used, so a mouse, a finger and a pen all go through the same code.

const WHEEL_ZOOM_SPEED = 0.0015; // how strongly one wheel step zooms
const KEY_ZOOM_FACTOR = 1.25;
const LINE_HEIGHT_PX = 16; // some mice scroll in "lines" instead of pixels

// --- pure helpers (no DOM, easy to test) --------------------------------------------------------

/**
 * What should a wheel event do? Returns
 *   { type: "zoom", factor }  for Ctrl/Cmd + wheel (and trackpad pinch, which browsers report that way)
 *   { type: "pan", dx, dy }   for a plain wheel / two-finger trackpad scroll (Shift scrolls sideways)
 */
export function wheelAction({ deltaX, deltaY, deltaMode, ctrlKey, metaKey, shiftKey }) {
  // Normalise to pixels: deltaMode 1 = lines, 2 = pages.
  const unit = deltaMode === 1 ? LINE_HEIGHT_PX : deltaMode === 2 ? 800 : 1;
  const dx = deltaX * unit;
  const dy = deltaY * unit;

  if (ctrlKey || metaKey) return { type: "zoom", factor: Math.exp(-dy * WHEEL_ZOOM_SPEED) };

  // Shift + wheel on a mouse reports vertical movement; treat it as horizontal.
  if (shiftKey && dx === 0) return { type: "pan", dx: -dy, dy: 0 };
  return { type: "pan", dx: -dx, dy: -dy };
}

/**
 * Two fingers moved from `before` to `after` (each a pair of { x, y }). Returns how the board should
 * follow them: slide by (dx, dy) and zoom by `factor` around `center`.
 */
export function pinchStep(before, after) {
  const middle = (pair) => ({ x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 });
  const spread = (pair) => Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);

  const centerBefore = middle(before);
  const centerAfter = middle(after);
  const spreadBefore = spread(before);

  return {
    dx: centerAfter.x - centerBefore.x,
    dy: centerAfter.y - centerBefore.y,
    factor: spreadBefore === 0 ? 1 : spread(after) / spreadBefore,
    center: centerAfter,
  };
}

const KEY_PAN_PX = 80; // how far one arrow key press moves the view
const ARROW_PAN = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export const isTyping = (target) =>
  typeof HTMLElement !== "undefined" &&
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

// --- attaching to the DOM -----------------------------------------------------------------------

/**
 * Wire pointer, wheel and keyboard input on `canvas` (the overlay canvas, which sits on top) and
 * `container` (the focusable wrapper) to the engine. Returns a function that removes everything.
 *
 * The engine emits "pointer" events for the tools:
 *   { phase: "down" | "move" | "up" | "cancel" | "hover",
 *     world, screen, points,        // points: every position since the last event, in world units
 *     pointerType, shiftKey, altKey, ctrlKey, metaKey, pointerId }
 * "cancel" also means: a second finger landed (that is a pan/zoom, not a drawing), so drop the
 * gesture in progress.
 */
export function attachInput(engine, { canvas, container }) {
  const pointers = new Map(); // pointerId -> latest screen position { x, y }
  let spaceDown = false;
  let panning = null; // { pointerId } while a one-pointer pan is in progress
  let drawing = null; // { pointerId } while a tool gesture is in progress

  /** Position of a pointer event inside the canvas, in CSS pixels. */
  const screenPoint = (event) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const pointerPayload = (phase, event, points) => {
    const screen = screenPoint(event);
    return {
      phase,
      screen,
      world: engine.screenToWorld(screen),
      points: points ?? [engine.screenToWorld(screen)],
      pointerType: event.pointerType,
      pointerId: event.pointerId,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
    };
  };

  const wantsPan = (event) => event.button === 1 || spaceDown || engine.panMode;

  const refreshCursor = () => {
    canvas.style.cursor = panning ? "grabbing" : spaceDown || engine.panMode ? "grab" : "";
    if (!panning && !spaceDown && !engine.panMode) engine.updateCursor();
  };

  function cancelDrawing(event) {
    if (!drawing) return;
    engine.emit("pointer", pointerPayload("cancel", event));
    drawing = null;
  }

  function onPointerDown(event) {
    // Right button is for the browser's context menu; ignore everything but left/middle/touch/pen.
    if (event.button !== 0 && event.button !== 1) return;

    try {
      canvas.setPointerCapture(event.pointerId); // keep receiving moves even outside the canvas
    } catch {
      // The browser refuses if the pointer is already gone (or is not a real one): carry on without it.
    }
    pointers.set(event.pointerId, screenPoint(event));
    container.focus({ preventScroll: true });

    // A second finger turns whatever was happening into a pan/pinch.
    if (pointers.size >= 2) {
      cancelDrawing(event);
      panning = null;
      return;
    }

    event.preventDefault();
    if (wantsPan(event)) {
      panning = { pointerId: event.pointerId };
      refreshCursor();
    } else {
      drawing = { pointerId: event.pointerId };
      engine.emit("pointer", pointerPayload("down", event));
    }
  }

  function onPointerMove(event) {
    const before = pointers.get(event.pointerId);
    const now = screenPoint(event);

    // Nobody is pressing: just a hover (used later to show this user's cursor to others).
    if (!before) {
      engine.emit("pointer", pointerPayload("hover", event));
      return;
    }
    pointers.set(event.pointerId, now);

    // Two fingers: pan and zoom together, following the fingers.
    if (pointers.size === 2) {
      const [a, b] = [...pointers.keys()];
      const previous = [
        a === event.pointerId ? before : pointers.get(a),
        b === event.pointerId ? before : pointers.get(b),
      ];
      const current = [pointers.get(a), pointers.get(b)];
      const step = pinchStep(previous, current);
      engine.panBy(step.dx, step.dy);
      engine.zoomAt(step.center, step.factor);
      return;
    }

    if (panning?.pointerId === event.pointerId) {
      engine.panBy(now.x - before.x, now.y - before.y);
    } else if (drawing?.pointerId === event.pointerId) {
      // Browsers batch fast movement; the coalesced events keep every point so curves stay smooth.
      const batch = event.getCoalescedEvents?.() ?? [];
      const points = (batch.length ? batch : [event]).map((e) =>
        engine.screenToWorld(screenPoint(e)),
      );
      engine.emit("pointer", pointerPayload("move", event, points));
    }
  }

  function onPointerEnd(event) {
    const wasKnown = pointers.delete(event.pointerId);
    if (!wasKnown) return;

    if (panning?.pointerId === event.pointerId) {
      panning = null;
      refreshCursor();
    }
    if (drawing?.pointerId === event.pointerId) {
      engine.emit(
        "pointer",
        pointerPayload(event.type === "pointercancel" ? "cancel" : "up", event),
      );
      drawing = null;
    }
  }

  function onWheel(event) {
    event.preventDefault(); // do not scroll the page behind the board
    const action = wheelAction(event);
    if (action.type === "zoom") engine.zoomAt(screenPoint(event), action.factor);
    else engine.panBy(action.dx, action.dy);
  }

  function onKeyDown(event) {
    if (isTyping(event.target)) return; // typing in a text box must not move the board
    if (event.target !== container) return; // keys on the buttons inside the board are theirs

    if (event.code === "Space") {
      event.preventDefault(); // Space must not scroll the page
      if (!spaceDown) {
        spaceDown = true;
        refreshCursor();
      }
      return;
    }
    // Space held + arrow keys moves around the board (the keyboard way to pan).
    const arrow = ARROW_PAN[event.key];
    if (spaceDown && arrow) {
      event.preventDefault();
      event.stopImmediatePropagation(); // the arrows must not also nudge the selected element
      engine.panBy(-arrow[0] * KEY_PAN_PX, -arrow[1] * KEY_PAN_PX);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === "+" || event.key === "=") engine.zoomBy(KEY_ZOOM_FACTOR);
    else if (event.key === "-" || event.key === "_") engine.zoomBy(1 / KEY_ZOOM_FACTOR);
    else if (event.key === "0") engine.setZoom(1);
    else if (event.key === "1") engine.fitContent();
  }

  function onKeyUp(event) {
    if (event.code === "Space" && spaceDown) {
      spaceDown = false;
      refreshCursor();
    }
  }

  // If the window loses focus while Space is held, the key-up is never seen: release it here.
  const onBlur = () => {
    if (spaceDown) {
      spaceDown = false;
      refreshCursor();
    }
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerEnd);
  canvas.addEventListener("pointercancel", onPointerEnd);
  // `passive: false` is what allows preventDefault() to stop the page from scrolling.
  canvas.addEventListener("wheel", onWheel, { passive: false });
  container.addEventListener("keydown", onKeyDown);
  container.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  return function detach() {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerEnd);
    canvas.removeEventListener("pointercancel", onPointerEnd);
    canvas.removeEventListener("wheel", onWheel);
    container.removeEventListener("keydown", onKeyDown);
    container.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
  };
}
