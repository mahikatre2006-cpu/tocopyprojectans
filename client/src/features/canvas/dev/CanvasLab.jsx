import { useRef, useState } from "react";
import { Whiteboard } from "../Whiteboard.jsx";
import { makeSampleElements } from "./sampleData.js";

/**
 * DEVELOPMENT ONLY (route /_canvas, not part of the production build).
 * A playground for the canvas engine: fill the board with thousands of made-up elements and measure
 * how fast it draws. This is how the performance targets in the PRD (M5-11) are checked.
 */
export default function CanvasLab() {
  const engineRef = useRef(null);
  const [elements, setElements] = useState(() => makeSampleElements(200));
  const [report, setReport] = useState("");
  const [hit, setHit] = useState("(click the board)");

  function seed(count) {
    setElements(makeSampleElements(count));
    setReport("");
  }

  /**
   * Time 120 redraws while panning, and report the cost of one redraw. Redraws are timed directly
   * (not through animation frames), so the result is the same even if the browser is throttling
   * frames in a background tab. "Fps" is the best the engine could reach: 1000 / average redraw.
   * (This measures the time spent issuing the drawing commands; the browser may still be
   * rasterising a little afterwards.)
   */
  function timeRedraws(engine) {
    // Warm up first: the very first redraws fill the text-measurement cache and let the browser
    // optimise the code, so they are slower than what a user feels while working.
    for (let i = 0; i < 10; i++) {
      engine.panBy(i % 2 === 0 ? 12 : -12, 4);
      engine.render();
    }

    const times = [];
    for (let i = 0; i < 120; i++) {
      engine.panBy(i % 2 === 0 ? 12 : -12, 4);
      engine.render(); // draw right now so we can time it
      times.push(engine.stats.lastRenderMs);
    }
    times.sort((a, b) => a - b);
    const average = times.reduce((sum, t) => sum + t, 0) / times.length;
    return {
      average,
      p95: times[Math.floor(times.length * 0.95)],
      worst: times.at(-1),
      drawn: engine.stats.lastDrawnCount,
    };
  }

  function measure() {
    const engine = engineRef.current;
    const describe = (label, r) =>
      `${label}: ${r.drawn} drawn, redraw avg ${r.average.toFixed(1)} ms, p95 ${r.p95.toFixed(1)} ms, ` +
      `worst ${r.worst.toFixed(1)} ms (up to ${(1000 / r.average).toFixed(0)} fps)`;

    engine.fitContent(); // zoomed out: as much as possible is on screen at once
    const everything = timeRedraws(engine);
    engine.setViewport({ ...engine.getViewport(), zoom: 1 }); // a normal working view
    const normal = timeRedraws(engine);

    setReport(
      `${elements.length} elements. ${describe("Everything visible", everything)}. ` +
        `${describe("100% zoom", normal)}.`,
    );
  }

  function showHit(event) {
    const engine = engineRef.current;
    const box = event.currentTarget.getBoundingClientRect();
    const world = engine.screenToWorld({ x: event.clientX - box.left, y: event.clientY - box.top });
    const found = engine.hitTest(world);
    setHit(found ? `${found.type} "${found.id}"` : "nothing");
  }

  return (
    <main>
      <h1>Canvas lab (development only)</h1>
      <p>
        {[100, 5000, 20000].map((count) => (
          <button key={count} type="button" onClick={() => seed(count)}>
            {count.toLocaleString()} elements
          </button>
        ))}{" "}
        <button type="button" onClick={() => engineRef.current.fitContent()}>
          Fit all
        </button>{" "}
        <button type="button" onClick={measure}>
          Measure (3 s)
        </button>
      </p>
      <p role="status">{report || "Pick a size, then press Measure."}</p>
      <p>Element under the pointer on click: {hit}</p>
      <div style={{ height: "70vh" }} onClick={showHit}>
        <Whiteboard
          elements={elements}
          onReady={(engine) => {
            engineRef.current = engine;
            window.__canvasEngine = engine; // handy for poking at the engine from the browser console
          }}
        />
      </div>
    </main>
  );
}
