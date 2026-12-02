import { useState } from "react";
import { Modal } from "./Modal.jsx";

/**
 * An "Are you sure?" pop-up. Show it by rendering it, hide it by not rendering it:
 *
 *   {askingToDelete && (
 *     <ConfirmDialog
 *       title="Delete this board?"
 *       confirmLabel="Delete board"
 *       confirmPhrase={board.name}      // optional: the user must type this to unlock the button
 *       busy={deleting}                 // optional: disables the buttons while a request runs
 *       error={errorMessage}            // optional: shown inside the dialog
 *       onConfirm={handleDelete}
 *       onCancel={() => setAskingToDelete(false)}
 *     >
 *       <p>This cannot be undone.</p>
 *     </ConfirmDialog>
 *   )}
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  confirmPhrase,
  busy = false,
  error = "",
  onConfirm,
  onCancel,
}) {
  const [typed, setTyped] = useState("");

  const phraseMatches = !confirmPhrase || typed.trim() === confirmPhrase;
  const canConfirm = phraseMatches && !busy;

  function handleSubmit(event) {
    event.preventDefault();
    if (canConfirm) onConfirm();
  }

  return (
    <Modal title={title} onClose={onCancel} closeDisabled={busy}>
      <form onSubmit={handleSubmit}>
        {children}
        {confirmPhrase && (
          <p>
            <label>
              Type <strong>{confirmPhrase}</strong> to confirm
              <input
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                autoComplete="off"
                autoFocus
              />
            </label>
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>{" "}
        <button type="submit" disabled={!canConfirm}>
          {busy ? "Working..." : confirmLabel}
        </button>
      </form>
    </Modal>
  );
}
