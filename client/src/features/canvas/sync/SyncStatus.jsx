import { useEffect } from "react";
import { toast } from "../../../store/toastStore.js";
import { useSyncStore } from "../../../store/syncStore.js";

const CONNECTION_LABELS = {
  connecting: "Connecting...",
  connected: "Connected",
  reconnecting: "Reconnecting...",
  offline: "Offline",
};

/**
 * Shows whether the board is connected and saved (PRD M8-15, M8-16):
 *
 *   Connected / Reconnecting... / Offline      the connection
 *   Saving... / All changes saved / Offline - will sync      your changes
 *   a warning while offline
 *
 * and turns the messages of the sync layer (a refused change, a failed undo) into toasts.
 * Only changes of the CONNECTION are spoken to screen readers; "Saving..." and "All changes saved"
 * would otherwise be read out after every stroke.
 */
export function SyncStatus({ canEdit }) {
  const connection = useSyncStore((state) => state.connection);
  const phase = useSyncStore((state) => state.phase);
  const pending = useSyncStore((state) => state.pending);
  const notice = useSyncStore((state) => state.notice);
  const update = useSyncStore((state) => state.update);

  useEffect(() => {
    if (!notice) return;
    toast(notice, { kind: "error" });
    update({ notice: null });
  }, [notice, update]);

  if (phase !== "ready") return null;

  const online = connection === "connected";
  let saveText = "Offline - will sync";
  if (online) saveText = pending > 0 ? "Saving..." : "All changes saved";

  return (
    <div className="board-topbar-group">
      <span>
        <strong>{CONNECTION_LABELS[connection] ?? connection}</strong>
        {canEdit && <> &middot; {saveText}</>}
      </span>
      <span className="sr-only" role="status">
        {CONNECTION_LABELS[connection] ?? connection}
      </span>
      {!online && canEdit && (
        <span role="alert">You are offline - changes will sync when you reconnect.</span>
      )}
    </div>
  );
}
