import { useEffect, useRef, useState } from "react";
import { CanvasEngine } from "./engine/CanvasEngine.js";
import { attachInput } from "./engine/input.js";
import { ZoomControls } from "./ZoomControls.jsx";

const STEP = 1.25; // how much one press of + or - zooms

/**
 * The whiteboard canvas. It fills its parent (give the parent a height) and shows `elements`.
 *
 *   <Whiteboard elements={elements} panMode={false} onReady={(engine, { container }) => ...}>
 *     ...things that float on top of the board (a text editor)...
 *   </Whiteboard>
 *
 *   elements   optional: hand the engine a complete list of elements. Leave it out when something
 *              else (the drawing tools + ElementStore) feeds the engine.
 *   panMode    true while the Hand tool is active (dragging pans instead of drawing)
 *   onReady    called once with the CanvasEngine and the board's container element
 *   children   rendered inside the board, positioned on top of the canvases
 *
 * The drawing itself is done by the CanvasEngine, outside React: panning and zooming never
 * re-render this component. React only re-renders to update the zoom percentage in the corner.
 */
export function Whiteboard({ elements, panMode = false, onReady, children }) {
  const containerRef = useRef(null);
  const staticRef = useRef(null);
  const overlayRef = useRef(null);
  const engineRef = useRef(null);
  const onReadyRef = useRef(onReady);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  // Create the engine once when the component appears, and tear it down when it goes away.
  useEffect(() => {
    const container = containerRef.current;
    const engine = new CanvasEngine({
      staticCanvas: staticRef.current,
      overlayCanvas: overlayRef.current,
    });
    engineRef.current = engine;

    const stopWatchingViewport = engine.on("viewport", (viewport) => setZoom(viewport.zoom));
    const detachInput = attachInput(engine, { canvas: overlayRef.current, container });

    // Keep the canvases the same size as the container, and sharp on high-resolution screens.
    const fit = () => {
      const { width, height } = container.getBoundingClientRect();
      engine.resize(width, height, window.devicePixelRatio);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    // The pixel ratio also changes when the browser is zoomed or the window moves to another screen.
    window.addEventListener("resize", fit);

    onReadyRef.current?.(engine, { container });

    return () => {
      window.removeEventListener("resize", fit);
      observer.disconnect();
      detachInput();
      stopWatchingViewport();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Hand the elements and the pan mode to the engine whenever they change.
  useEffect(() => {
    if (elements) engineRef.current?.setElements(elements);
  }, [elements]);

  useEffect(() => {
    engineRef.current?.setPanMode(panMode);
  }, [panMode]);

  // `touch-action: none` stops the browser from scrolling or zooming the page while a finger is on
  // the board; the engine handles pan and pinch itself.
  const layer = { position: "absolute", inset: 0, width: "100%", height: "100%" };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      role="application"
      aria-label="Whiteboard canvas. Use the plus and minus keys to zoom, and hold Space and drag to move around."
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        touchAction: "none",
      }}
    >
      <canvas ref={staticRef} style={{ ...layer, pointerEvents: "none" }} aria-hidden="true" />
      <canvas ref={overlayRef} style={{ ...layer, touchAction: "none" }} aria-hidden="true" />
      {children}
      <ZoomControls
        zoom={zoom}
        onZoomIn={() => engineRef.current?.zoomBy(STEP)}
        onZoomOut={() => engineRef.current?.zoomBy(1 / STEP)}
        onReset={() => engineRef.current?.setZoom(1)}
        onFit={() => engineRef.current?.fitContent()}
      />
    </div>
  );
}
