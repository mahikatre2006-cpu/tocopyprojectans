import "@fontsource/anton/400.css";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/700.css";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { DeleteBoardDialog } from "../features/boards/DeleteBoardDialog.jsx";
import { LeaveBoardDialog } from "../features/boards/LeaveBoardDialog.jsx";
import { RenameBoardForm } from "../features/boards/RenameBoardForm.jsx";
import { BoardCanvas } from "../features/canvas/BoardCanvas.jsx";
import { ShareDialog } from "../features/share/ShareDialog.jsx";
import { can, ACTIONS } from "@boardly/shared";
import { ApiError } from "../lib/api.js";
import { fetchBoard } from "../lib/boards.js";
import { toast } from "../store/toastStore.js";

const ROLE_LABELS = { owner: "Owner", editor: "Editor", viewer: "Viewer (view only)" };

/**
 * /board/:boardId
 *
 * Shows the board with its drawing tools (editors) or view-only (viewers), who you are on it, and
 * lets you share it (owner), rename (owner), delete (owner) or leave (everyone else).
 *
 * `key={boardId}` makes React start with a clean slate whenever the URL points at a different board.
 */
export default function BoardPage() {
  const { boardId } = useParams();
  return <BoardView key={boardId} boardId={boardId} />;
}

function BoardView({ boardId }) {
  const navigate = useNavigate();

  // What the page is doing: "loading" | "ready" | "notFound" | "error"
  const [load, setLoad] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0); // bump to load again

  const [renaming, setRenaming] = useState(false);
  const [sharing, setSharing] = useState(false); // is the Share window open? (owner only)
  const [dialog, setDialog] = useState(null); // null | "delete" | "leave"

  // Load the board whenever we arrive or the user presses "Try again".
  useEffect(() => {
    let ignore = false; // set when this page goes away, so a late answer is thrown away

    fetchBoard(boardId)
      .then((board) => !ignore && setLoad({ status: "ready", board }))
      .catch((err) => {
        if (ignore) return;
        // 404 means "no such board, or you are not a member" - the server deliberately does not say which.
        const notFound = err instanceof ApiError && err.status === 404;
        setLoad(notFound ? { status: "notFound" } : { status: "error", message: err.message });
      });

    return () => {
      ignore = true;
    };
  }, [boardId, attempt]);

  function tryAgain() {
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  }

  // Live news (a new role, a new name) changes the board we already loaded.
  const updateBoard = (change) =>
    setLoad((current) =>
      current.status === "ready" ? { ...current, board: { ...current.board, ...change } } : current,
    );

  const backToBoards = () => navigate("/boards", { replace: true });

  // --- the different things the page can show ---------------------------------------------------

  if (load.status === "loading") {
    return (
      <main id="main-content" tabIndex={-1} className="board-notice">
        <p role="status">Loading board...</p>
        <div className="skeleton" aria-hidden="true" style={{ height: "40vh" }} />
      </main>
    );
  }

  if (load.status === "notFound") {
    return (
      <main id="main-content" tabIndex={-1} className="board-notice">
        <h1>Board not found</h1>
        <p>
          It may have been deleted, or you may not have access to it. If someone invited you, open
          their invite link, or join with the room code they gave you.
        </p>
        <p>
          <Link to="/boards?join=1">Join with a code</Link> &middot;{" "}
          <Link to="/boards">Back to my boards</Link>
        </p>
      </main>
    );
  }

  if (load.status === "error") {
    return (
      <main id="main-content" tabIndex={-1} role="alert" className="board-notice">
        <h1>Could not load the board</h1>
        <p>{load.message}</p>
        <button type="button" onClick={tryAgain}>
          Try again
        </button>{" "}
        <Link to="/boards">Back to my boards</Link>
      </main>
    );
  }

  const { board } = load;
  const isOwner = board.role === "owner";

  return (
    <main id="main-content" tabIndex={-1} className="board-page">
      <BoardCanvas
        boardId={board.id}
        boardName={board.name}
        role={board.role}
        canEdit={can(board.role, ACTIONS.ELEMENT_EDIT)}
        leading={
          <>
            <Link to="/boards">&larr; My boards</Link>
            {renaming ? (
              <RenameBoardForm
                board={board}
                onRenamed={(updated) => {
                  setLoad({ status: "ready", board: updated });
                  setRenaming(false);
                  toast("Board renamed.");
                }}
                onCancel={() => setRenaming(false)}
              />
            ) : (
              <h1>{board.name}</h1>
            )}
            <span>Your role: {ROLE_LABELS[board.role] ?? board.role}</span>
          </>
        }
        actions={
          <>
            {isOwner && (
              <button type="button" className="board-share" onClick={() => setSharing(true)}>
                Share
              </button>
            )}
            {isOwner && !renaming && (
              <button type="button" onClick={() => setRenaming(true)}>
                Rename board
              </button>
            )}
            {isOwner ? (
              <button type="button" onClick={() => setDialog("delete")}>
                Delete board
              </button>
            ) : (
              <button type="button" onClick={() => setDialog("leave")}>
                Leave board
              </button>
            )}
          </>
        }
        onRoleChanged={(role) => updateBoard({ role })}
        onRenamed={(name) => updateBoard({ name })}
        onClosed={(reason) => navigate("/boards", { replace: true, state: { closed: reason } })}
        onRetry={tryAgain}
      />

      {sharing && <ShareDialog board={board} onClose={() => setSharing(false)} />}

      {dialog === "delete" && (
        <DeleteBoardDialog
          board={board}
          onDeleted={backToBoards}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog === "leave" && (
        <LeaveBoardDialog board={board} onLeft={backToBoards} onCancel={() => setDialog(null)} />
      )}
    </main>
  );
}
