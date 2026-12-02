import { useCallback, useEffect, useRef, useState } from "react";
import { appendUnique, listBoards } from "../../lib/boards.js";

/**
 * Loads the dashboard's boards for the chosen tab and search text, one page at a time.
 *
 *   const list = useBoardList({ filter: "owned", query: "sprint" });
 *   list.status       "loading" | "ready" | "error"
 *   list.items        the boards loaded so far
 *   list.hasMore      is there another page?
 *   list.loadMore()   fetch the next page and add it below
 *   list.reload()     start again from the first page (e.g. after "Try again")
 *   list.removeItem(id) / list.renameItem(id, name)   update the list without asking the server
 *
 * Changing the tab or the search text starts again from the first page. Answers that arrive after
 * that (slow requests from the old tab or search) are thrown away.
 */
export function useBoardList({ filter, query }) {
  const [state, setState] = useState({ status: "loading", items: [], nextCursor: null, error: "" });
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  // Counts how many times we started over, so a late answer can tell it is out of date.
  const generation = useRef(0);

  // Load the first page whenever the tab, the search text or "reload" changes.
  useEffect(() => {
    generation.current += 1;
    const mine = generation.current;

    setState({ status: "loading", items: [], nextCursor: null, error: "" });
    setLoadMoreError("");

    listBoards({ filter, q: query })
      .then((page) => {
        if (generation.current !== mine) return;
        setState({ status: "ready", items: page.items, nextCursor: page.nextCursor, error: "" });
      })
      .catch((err) => {
        if (generation.current !== mine) return;
        setState({ status: "error", items: [], nextCursor: null, error: err.message });
      });
  }, [filter, query, reloadCount]);

  const loadMore = useCallback(async () => {
    if (!state.nextCursor || loadingMore) return;
    const mine = generation.current;

    setLoadingMore(true);
    setLoadMoreError("");
    try {
      const page = await listBoards({ filter, q: query, cursor: state.nextCursor });
      if (generation.current !== mine) return;
      setState((s) => ({
        ...s,
        items: appendUnique(s.items, page.items),
        nextCursor: page.nextCursor,
      }));
    } catch (err) {
      if (generation.current === mine) setLoadMoreError(err.message);
    } finally {
      setLoadingMore(false);
    }
  }, [filter, query, state.nextCursor, loadingMore]);

  const reload = useCallback(() => setReloadCount((n) => n + 1), []);

  const removeItem = useCallback((id) => {
    setState((s) => ({ ...s, items: s.items.filter((board) => board.id !== id) }));
  }, []);

  const renameItem = useCallback((id, name) => {
    setState((s) => ({
      ...s,
      items: s.items.map((board) => (board.id === id ? { ...board, name } : board)),
    }));
  }, []);

  return {
    status: state.status,
    items: state.items,
    error: state.error,
    hasMore: state.nextCursor !== null,
    loadingMore,
    loadMoreError,
    loadMore,
    reload,
    removeItem,
    renameItem,
  };
}
