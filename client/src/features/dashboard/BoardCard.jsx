import { useState } from "react";
import { Link } from "react-router-dom";
import { Modal } from "../../components/Modal.jsx";
import { DeleteBoardDialog } from "../boards/DeleteBoardDialog.jsx";
import { LeaveBoardDialog } from "../boards/LeaveBoardDialog.jsx";
import { RenameBoardForm } from "../boards/RenameBoardForm.jsx";

const ROLE_LABELS = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

/**
 * One board in the dashboard list: its name (a link that opens it), who you are on it, who owns
 * it, and the actions you are allowed to use. Owners can rename and delete; everyone else can leave.
 *
 * The card tells the page what changed, and the page updates the list:
 *   onRenamed(newName)   the board was renamed
 *   onGone()             the board is no longer in my list (deleted, or I left it)
 */
export function BoardCard({ board, onRenamed, onGone }) {
  const [dialog, setDialog] = useState(null); // null | "rename" | "delete" | "leave"
  const isOwner = board.role === "owner";
  const closeDialog = () => setDialog(null);

  return (
    <li className="board-card">
      <h2 style={{ overflowWrap: "anywhere" }}>
        {/* Very long names wrap instead of overflowing; the full name is also in the tooltip. */}
        <Link to={`/board/${board.id}`} title={board.name}>
          {board.name}
        </Link>
      </h2>
      <p className="bc-meta">
        {ROLE_LABELS[board.role]}
        {!isOwner && <> · owned by {board.ownerName}</>} · {board.memberCount}{" "}
        {board.memberCount === 1 ? "member" : "members"}
      </p>
      <p className="bc-when">Last opened {new Date(board.lastOpenedAt).toLocaleString()}</p>

      <p className="bc-actions">
        <Link to={`/board/${board.id}`}>Open</Link>{" "}
        {isOwner ? (
          <>
            <button type="button" onClick={() => setDialog("rename")}>
              Rename
            </button>{" "}
            <button type="button" onClick={() => setDialog("delete")}>
              Delete
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setDialog("leave")}>
            Leave
          </button>
        )}
      </p>

      {dialog === "rename" && (
        <Modal title="Rename board" onClose={closeDialog}>
          <RenameBoardForm
            board={board}
            onRenamed={(updated) => {
              onRenamed(updated.name);
              closeDialog();
            }}
            onCancel={closeDialog}
          />
        </Modal>
      )}
      {dialog === "delete" && (
        <DeleteBoardDialog board={board} onDeleted={onGone} onCancel={closeDialog} />
      )}
      {dialog === "leave" && (
        <LeaveBoardDialog board={board} onLeft={onGone} onCancel={closeDialog} />
      )}
    </li>
  );
}
