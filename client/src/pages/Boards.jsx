import { useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { Modal } from "../components/Modal.jsx";
import { BoardCard } from "../features/dashboard/BoardCard.jsx";
import { useBoardList } from "../features/dashboard/useBoardList.js";
import { JoinWithCodeForm } from "../features/boards/JoinWithCodeForm.jsx";
import { NewBoardForm } from "../features/boards/NewBoardForm.jsx";
import { useDebouncedValue } from "../hooks/useDebouncedValue.js";
import { useAuthStore } from "../store/authStore.js";

const TABS = [
  { value: "all", label: "All" },
  { value: "owned", label: "Owned" },
  { value: "joined", label: "Joined" },
];

/**
 * /boards - the dashboard: every board you own or have joined, most recently opened first.
 * Tabs (All / Owned / Joined) and a search box narrow the list; "Show more" loads the next page.
 */
const CLOSED_MESSAGES = {
  deleted: "That board was deleted.",
  removed: "You are no longer a member of that board.",
};

export default function Boards() {
  const user = useAuthStore((s) => s.user);
  // Sent here by the board page when a board was closed under you (deleted, or you were removed).
  const closedMessage = CLOSED_MESSAGES[useLocation().state?.closed];

  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  // "/boards?join=1" (a link from the "no access" page) opens the join window at once.
  const [params] = useSearchParams();
  const [modal, setModal] = useState(params.get("join") === "1" ? "join" : null); // null | "new" | "join"

  // Wait until the user pauses typing (250 ms) before asking the server.
  const query = useDebouncedValue(search.trim(), 250);
  const list = useBoardList({ filter, query });
  const narrowed = filter !== "all" || query !== "";

  return (
    <main id="main-content" tabIndex={-1} className="dash">
      <header className="dash-head">
        <p className="dash-hi">Hello, {user?.displayName}</p>
        <h1>Your boards</h1>
        {closedMessage && (
          <p role="status" className="dash-note">
            {closedMessage}
          </p>
        )}
        <div className="dash-actions">
          <button type="button" className="pg-cta" onClick={() => setModal("new")}>
            New board
          </button>
          <button type="button" onClick={() => setModal("join")}>
            Join with a code
          </button>
        </div>
      </header>

      <section aria-label="Find boards" className="dash-find">
        <p className="dash-tabs">
          {TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              aria-pressed={filter === tab.value}
              onClick={() => setFilter(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </p>
        <p className="dash-search">
          <label>
            <span>Search boards</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              maxLength={80}
            />
          </label>
        </p>
      </section>

      {list.status === "loading" && (
        <p role="status" aria-busy="true">
          Loading your boards...
        </p>
      )}

      {list.status === "error" && (
        <p role="alert">
          {list.error}{" "}
          <button type="button" onClick={list.reload}>
            Try again
          </button>
        </p>
      )}

      {list.status === "ready" && list.items.length === 0 && (
        <section className="dash-empty">
          {narrowed ? (
            <p>No boards match. Try another tab or different search words.</p>
          ) : (
            <>
              <p>You do not have any boards yet.</p>
              <button type="button" onClick={() => setModal("new")}>
                Create your first board
              </button>
            </>
          )}
        </section>
      )}

      {list.items.length > 0 && (
        <>
          <p role="status" className="dash-count">
            Showing {list.items.length} board{list.items.length === 1 ? "" : "s"}
            {list.hasMore ? " so far" : ""}.
          </p>
          <ul className="board-grid">
            {list.items.map((board) => (
              <BoardCard
                key={board.id}
                board={board}
                onRenamed={(name) => list.renameItem(board.id, name)}
                onGone={() => list.removeItem(board.id)}
              />
            ))}
          </ul>
        </>
      )}

      {list.hasMore && (
        <p className="dash-more">
          <button type="button" onClick={list.loadMore} disabled={list.loadingMore}>
            {list.loadingMore ? "Loading..." : "Show more"}
          </button>
          {list.loadMoreError && <span role="alert"> {list.loadMoreError}</span>}
        </p>
      )}

      {modal === "new" && (
        <Modal title="New board" onClose={() => setModal(null)}>
          <NewBoardForm />
          <button type="button" onClick={() => setModal(null)}>
            Cancel
          </button>
        </Modal>
      )}
      {modal === "join" && (
        <Modal title="Join with a room code" onClose={() => setModal(null)}>
          <JoinWithCodeForm />
          <button type="button" onClick={() => setModal(null)}>
            Cancel
          </button>
        </Modal>
      )}
    </main>
  );
}
