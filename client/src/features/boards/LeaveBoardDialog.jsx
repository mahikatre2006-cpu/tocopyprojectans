import { useState } from "react";
import { toast } from "../../store/toastStore.js";
import { ConfirmDialog } from "../../components/ConfirmDialog.jsx";
import { ApiError } from "../../lib/api.js";
import { leaveBoard } from "../../lib/boards.js";

/**
 * "Leave this board?" - for editors and viewers (the owner deletes the board instead).
 * `onLeft()` runs once the user is off the board (also if they already were); `onCancel()` closes it.
 */
export function LeaveBoardDialog({ board, onLeft, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleConfirm() {
    setBusy(true);
    setError("");
    try {
      await leaveBoard(board.id);
      toast("You left the board.");
      onLeft();
    } catch (err) {
      // 404 means the board is gone or the user was already removed: nothing left to leave.
      if (err instanceof ApiError && err.status === 404) return onLeft();
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      title="Leave this board?"
      confirmLabel="Leave board"
      busy={busy}
      error={error}
      onConfirm={handleConfirm}
      onCancel={onCancel}
    >
      <p>You will lose access unless someone invites you again.</p>
    </ConfirmDialog>
  );
}
