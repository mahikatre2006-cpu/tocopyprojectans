import { useState } from "react";
import { toast } from "../../store/toastStore.js";
import { ConfirmDialog } from "../../components/ConfirmDialog.jsx";
import { ApiError } from "../../lib/api.js";
import { deleteBoard } from "../../lib/boards.js";

/**
 * "Delete this board?" - the owner must type the board's name to unlock the button.
 * `onDeleted()` runs once the board is gone (also if it was already gone); `onCancel()` closes it.
 */
export function DeleteBoardDialog({ board, onDeleted, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleConfirm() {
    setBusy(true);
    setError("");
    try {
      await deleteBoard(board.id);
      toast("Board deleted.");
      onDeleted();
    } catch (err) {
      // 404 means it is already gone (deleted elsewhere): the goal is reached, so carry on.
      if (err instanceof ApiError && err.status === 404) return onDeleted();
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      title="Delete this board?"
      confirmLabel="Delete board"
      confirmPhrase={board.name}
      busy={busy}
      error={error}
      onConfirm={handleConfirm}
      onCancel={onCancel}
    >
      <p>This deletes the board and everything on it for everyone. This cannot be undone.</p>
    </ConfirmDialog>
  );
}
