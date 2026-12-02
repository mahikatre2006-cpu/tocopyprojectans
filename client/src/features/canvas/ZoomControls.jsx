/**
 * The zoom buttons in the corner of the board: zoom out, current level, zoom in, 100 %, fit all.
 * `zoom` is the current level (1 = 100 %). Every button has a text label for screen readers.
 */
export function ZoomControls({ zoom, onZoomIn, onZoomOut, onReset, onFit }) {
  return (
    <div role="group" aria-label="Zoom" style={{ position: "absolute", right: 12, bottom: 12 }}>
      <button type="button" onClick={onZoomOut} aria-label="Zoom out" title="Zoom out (-)">
        &minus;
      </button>{" "}
      {/* Not a live region: it changes with every notch of the mouse wheel. */}
      <span>
        <span className="sr-only">Zoom level </span>
        {Math.round(zoom * 100)}%
      </span>{" "}
      <button type="button" onClick={onZoomIn} aria-label="Zoom in" title="Zoom in (+)">
        +
      </button>{" "}
      <button type="button" onClick={onReset} title="Zoom to 100% (0)">
        100%
      </button>{" "}
      <button type="button" onClick={onFit} title="Fit everything on screen (1)">
        Fit
      </button>
    </div>
  );
}
