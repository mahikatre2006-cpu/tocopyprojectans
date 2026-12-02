/**
 * The Export PNG button and a "transparent background" option (PRD M12-01 ... 04). The result
 * ("Saved boardly-....png") appears as a message (toast). Available to every role. Plain for now;
 * the final look comes with the design system (M17).
 */
export function ExportControls({ exporter }) {
  const { run, busy, transparent, setTransparent } = exporter;

  return (
    <>
      <button
        type="button"
        onClick={run}
        disabled={busy}
        aria-busy={busy}
        aria-keyshortcuts="Control+Shift+E Meta+Shift+E"
        title="Download the board as a PNG image (Ctrl+Shift+E)"
      >
        {busy ? "Preparing image..." : "Export PNG"}
      </button>
      <label>
        <input
          type="checkbox"
          checked={transparent}
          onChange={(event) => setTransparent(event.target.checked)}
        />{" "}
        Transparent background
      </label>
    </>
  );
}
