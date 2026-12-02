import { useEffect, useRef } from "react";
import { usePresenceStore } from "../../store/presenceStore.js";
import { truncateName } from "./people.js";

/**
 * Other people's pointers, drawn on top of the board (PRD M9-03 ... M9-05, M9-08).
 *
 *   <CursorLayer engine={engine} cursors={cursorState} />
 *
 * React only decides WHO has a cursor element (the people list changes rarely). Where each cursor
 * is, and whether it shows, is written straight to the elements once per animation frame, so 20
 * moving cursors cause no re-render at all. The size is in screen pixels, so names stay readable
 * at any zoom, and the position follows pan and zoom because it is recomputed every frame.
 * The loop sleeps when nothing is moving or visible.
 */
export function CursorLayer({ engine, cursors }) {
  const people = usePresenceStore((state) => state.people);
  const you = usePresenceStore((state) => state.you);
  const others = people.filter((person) => person.userId !== you?.userId); // never your own cursor

  const nodes = useRef(new Map()); // userId -> its element
  const written = useRef(new Map()); // userId -> the last "transform|opacity" written (skip repeats)
  const wakeRef = useRef(() => {});

  useEffect(() => {
    let frame = null;
    let lastTime = 0;

    const draw = (time) => {
      frame = null;
      const elapsed = lastTime ? Math.min(time - lastTime, 100) : 16;
      lastTime = time;
      const active = cursors.step(elapsed);

      for (const [userId, node] of nodes.current) {
        const cursor = cursors.cursors.get(userId);
        if (!cursor) {
          write(userId, node, "translate3d(-100px,-100px,0)", 0);
          continue;
        }
        const screen = engine.worldToScreen({ x: cursor.x, y: cursor.y });
        const transform = `translate3d(${screen.x.toFixed(1)}px,${screen.y.toFixed(1)}px,0)`;
        write(userId, node, transform, cursors.isVisible(userId) ? 1 : 0);
      }

      if (active) frame = requestAnimationFrame(draw);
      else lastTime = 0;
    };

    function write(userId, node, transform, opacity) {
      const key = `${transform}|${opacity}`;
      if (written.current.get(userId) === key) return;
      written.current.set(userId, key);
      node.style.transform = transform;
      node.style.opacity = String(opacity);
    }

    const wake = () => {
      if (frame === null && typeof requestAnimationFrame === "function") {
        frame = requestAnimationFrame(draw);
      }
    };
    wakeRef.current = wake;

    // Respect "reduce motion": no gliding, cursors jump (PRD M13-06).
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const applyMotion = () => cursors.setReducedMotion(Boolean(motion?.matches));
    applyMotion();
    motion?.addEventListener?.("change", applyMotion);

    const stopCursors = cursors.subscribe(wake);
    const stopViewport = engine.on("viewport", wake); // panning or zooming moves every cursor on screen
    return () => {
      motion?.removeEventListener?.("change", applyMotion);
      stopCursors();
      stopViewport();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [engine, cursors]);

  // A new person's element appeared (or one left): place the elements once.
  useEffect(() => wakeRef.current());

  return (
    <div
      aria-hidden="true"
      style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}
    >
      {others.map((person) => (
        <div
          key={person.userId}
          ref={(node) => {
            if (node) nodes.current.set(person.userId, node);
            else {
              nodes.current.delete(person.userId);
              written.current.delete(person.userId);
            }
          }}
          data-cursor={person.userId}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            opacity: 0,
            transform: "translate3d(-100px,-100px,0)",
            transition: "opacity 300ms",
            willChange: "transform",
          }}
        >
          <svg width="16" height="20" viewBox="0 0 16 20" style={{ display: "block" }}>
            <path
              d="M1 1 L1 16 L5 12.5 L8 19 L10.5 18 L7.5 11.5 L13 11.5 Z"
              fill={person.color}
              stroke="#000"
              strokeWidth="1"
              strokeLinejoin="round"
            />
          </svg>
          <span
            style={{
              position: "absolute",
              left: 12,
              top: 16,
              padding: "1px 6px",
              background: person.color,
              color: "#0B0B0B",
              fontSize: 12,
              lineHeight: "16px",
              whiteSpace: "nowrap",
              borderRadius: 4,
            }}
          >
            {truncateName(person.displayName)}
          </span>
        </div>
      ))}
    </div>
  );
}
