import { Moon, Sun } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Announcer } from "../../components/Announcer.jsx";
import { Mark } from "../../home/Shapes.jsx";
import { RealtimeClient } from "../../lib/realtime.js";
import { announce } from "../../store/announceStore.js";
import { useAuthStore } from "../../store/authStore.js";
import { useCanvasUi } from "../../store/canvasUi.js";
import { useHistoryStore } from "../../store/historyStore.js";
import { usePresenceStore } from "../../store/presenceStore.js";
import { useSyncStore } from "../../store/syncStore.js";
import { CursorLayer } from "../presence/CursorLayer.jsx";
import { CursorState } from "../presence/CursorState.js";
import { PresenceBar } from "../presence/PresenceBar.jsx";
import { PresenceToasts } from "../presence/PresenceToasts.jsx";
import { PresenceTracker } from "../presence/PresenceTracker.js";
import { RemoteAnnouncer } from "./a11y/RemoteAnnouncer.js";
import { useCanvasMode } from "./canvasMode.js";
import { isTyping } from "./engine/input.js";
import { setCanvasMode } from "./engine/theme.js";
import { ElementStore } from "./ElementStore.js";
import { ExportControls } from "./export/ExportControls.jsx";
import { useBoardExport } from "./export/useBoardExport.js";
import { OnboardingHint } from "./help/OnboardingHint.jsx";
import { ShortcutsDialog } from "./help/ShortcutsDialog.jsx";
import { History } from "./history/History.js";
import { NoteColorDots } from "./NoteColorDots.jsx";
import { OutlinePanel } from "./outline/OutlinePanel.jsx";
import { StylePanel } from "./StylePanel.jsx";
import { BoardSync } from "./sync/BoardSync.js";
import { GhostLayer } from "./sync/GhostLayer.js";
import { SyncStatus } from "./sync/SyncStatus.jsx";
import { TextEditor } from "./TextEditor.jsx";
import { Toolbar } from "./Toolbar.jsx";
import { ToolController } from "./tools/ToolController.js";
import { TOOL_BY_ID } from "./tools/toolInfo.js";
import { Whiteboard } from "./Whiteboard.jsx";

/**
 * The board workspace (PRD M13-02): a top bar, the tools down the left (along the bottom on
 * tablets), the canvas in the middle, and a side column with the style panel and the outline.
 *
 *   <BoardCanvas boardId={id} boardName="..." role="editor" canEdit={true}
 *                leading={<...>} actions={<...>}
 *                onRoleChanged={...} onRenamed={...} onClosed={...} onRetry={...} />
 *
 * `leading` (the back link and board name) and `actions` (Share, Rename, Delete/Leave) are put in
 * the top bar by the page, which owns those things.
 *
 * `canEdit` is false for viewers: they can pan and zoom but every drawing tool is switched off.
 * The elements live in an ElementStore; the tools change it with operations, and the controller
 * keeps the canvas showing it. BoardSync (sync/) connects that store to the server: it loads the
 * saved board, sends your changes, and applies the changes other people make as they happen.
 *
 * The callbacks pass live news to the page: your role changed, the board was renamed, or you were
 * removed from it / it was deleted (onClosed("removed" | "deleted")).
 */
export function BoardCanvas({
  boardId,
  boardName,
  role,
  canEdit,
  leading,
  actions,
  onRoleChanged,
  onRenamed,
  onClosed,
  onRetry,
}) {
  const store = useMemo(() => new ElementStore(), []);
  const controllerRef = useRef(null);
  const syncRef = useRef(null);
  const presenceRef = useRef(null);
  const historyRef = useRef(null);
  const announcerRef = useRef(null);
  const stopPointerSharingRef = useRef(null);
  const stopAuthWatchRef = useRef(null);
  const cursors = useMemo(() => new CursorState(), []);
  const [engine, setEngine] = useState(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  // The style panel starts open beside the canvas on a wide screen, closed on a phone or tablet
  // (there it opens as a sheet above the tool bar, and the canvas keeps the room).
  const [styleOpen, setStyleOpen] = useState(
    () => window.matchMedia("(min-width: 1024px)").matches,
  );
  const canvasMode = useCanvasMode((state) => state.mode);
  const setMode = useCanvasMode((state) => state.setMode);
  const exporter = useBoardExport({ engine, boardName });

  // White or black workspace (a personal choice). Layout effect: it must be set before the engine's
  // first frame, and the canvas is redrawn when it changes.
  useLayoutEffect(() => {
    setCanvasMode(canvasMode);
    document.body.dataset.canvas = canvasMode;
    engine?.invalidate();
  }, [canvasMode, engine]);
  useEffect(
    () => () => {
      setCanvasMode("dark");
      delete document.body.dataset.canvas;
    },
    [],
  );
  const exportRef = useRef(exporter.run);
  exportRef.current = exporter.run;

  // The long-lived sync object always calls the newest callbacks.
  const callbacks = useRef({});
  useEffect(() => {
    callbacks.current = { onRoleChanged, onRenamed, onClosed };
  });

  const activeTool = useCanvasUi((state) => state.activeTool);
  const syncPhase = useSyncStore((state) => state.phase);
  const syncError = useSyncStore((state) => state.error);
  const loaded = useSyncStore((state) => state.loaded);
  const total = useSyncStore((state) => state.total);

  // The Whiteboard calls this once its engine exists.
  const handleReady = useCallback(
    (readyEngine, { container }) => {
      controllerRef.current?.destroy();
      syncRef.current?.destroy();
      presenceRef.current?.destroy();
      historyRef.current?.destroy();
      announcerRef.current?.destroy();
      stopPointerSharingRef.current?.();
      stopAuthWatchRef.current?.();
      useCanvasUi.getState().reset(canEdit);
      useSyncStore.getState().reset();

      const presence = new PresenceTracker({ store: usePresenceStore });
      presenceRef.current = presence;

      // Tells screen-reader users what other people do, without flooding them.
      const announcer = new RemoteAnnouncer({
        nameOf: (userId) =>
          usePresenceStore.getState().people.find((person) => person.userId === userId)
            ?.displayName,
        say: announce,
      });
      announcerRef.current = announcer;

      const ghosts = new GhostLayer({ engine: readyEngine, store });
      const client = new RealtimeClient();
      // The login ran out and could not be renewed: the page stays, a dialog asks for the password.
      client.on("authLost", () => useAuthStore.getState().sessionExpired());
      const sync = new BoardSync({
        boardId,
        role,
        store,
        ghosts,
        client,
        report: (change) => useSyncStore.getState().update(change),
        onRoleChanged: (newRole) => callbacks.current.onRoleChanged?.(newRole),
        onRenamed: (name) => callbacks.current.onRenamed?.(name),
        onClosed: (reason) => callbacks.current.onClosed?.(reason),
        onRemote: (news) => announcer.add(news),
        presence,
        cursors,
      });
      syncRef.current = sync;

      // Once the person has signed in again, reconnect straight away.
      stopAuthWatchRef.current = useAuthStore.subscribe((state, previous) => {
        if (state.status === "authenticated" && previous.status !== "authenticated") {
          sync.reconnect();
        }
      });

      // Everyone on the board shares their pointer - viewers too - so this does not depend on the tools.
      const stopPointer = readyEngine.on("pointer", (event) => {
        if (event.world) sync.broadcast.cursor(event.world);
      });
      const leave = () => sync.broadcast.cursorLeave();
      readyEngine.overlayCanvas.addEventListener?.("pointerleave", leave);
      stopPointerSharingRef.current = () => {
        stopPointer();
        readyEngine.overlayCanvas.removeEventListener?.("pointerleave", leave);
      };

      // Undo/redo of your own actions; a viewer has none (PRD M11).
      useHistoryStore.getState().reset();
      const history = new History({
        store,
        enabled: canEdit,
        publish: (labels) => useHistoryStore.getState().update(labels),
        notify: (notice) => useSyncStore.getState().update({ notice }),
        report: announce,
      });
      historyRef.current = history;

      controllerRef.current = new ToolController({
        engine: readyEngine,
        store,
        container,
        ui: useCanvasUi,
        broadcast: sync.broadcast,
        extraPaint: ghosts.paint,
        history,
        onExport: () => exportRef.current(),
      });
      setEngine(readyEngine);
      sync.start();
    },
    // `canEdit` and `role` are only starting values; later changes arrive through the sync object
    // (onRoleChanged) and the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, boardId, cursors],
  );

  // A role change while the board is open (for example the owner makes you a viewer).
  useEffect(() => {
    useCanvasUi.getState().setCanEdit(canEdit);
    historyRef.current?.setEnabled(canEdit);
  }, [canEdit]);

  // Shortcuts that work wherever the focus is on this page: ? (help) and Ctrl/Cmd+\ (outline).
  useEffect(() => {
    function onKeyDown(event) {
      if (isTyping(event.target) || document.querySelector("dialog[open]")) return;
      if (event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setShortcutsOpen(true);
      } else if (event.key === "\\" && (event.ctrlKey || event.metaKey) && !event.altKey) {
        event.preventDefault();
        setOutlineOpen((open) => !open);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(
    () => () => {
      controllerRef.current?.destroy();
      controllerRef.current = null;
      syncRef.current?.destroy();
      syncRef.current = null;
      presenceRef.current?.destroy();
      presenceRef.current = null;
      historyRef.current?.destroy();
      historyRef.current = null;
      announcerRef.current?.destroy();
      announcerRef.current = null;
      stopPointerSharingRef.current?.();
      stopPointerSharingRef.current = null;
      stopAuthWatchRef.current?.();
      stopAuthWatchRef.current = null;
    },
    [],
  );

  return (
    <div className="board-workspace">
      <div className="board-topbar">
        <div className="board-topbar-group board-brand">
          <span className="board-logo" aria-hidden="true">
            <Mark className="board-mark" />
          </span>
          {leading}
        </div>
        <span className="spacer" />
        <SyncStatus canEdit={canEdit} />
        <PresenceBar boardId={boardId} isOwner={role === "owner"} />
        <div className="board-topbar-group">
          <button
            type="button"
            className="board-theme"
            aria-pressed={canvasMode === "dark"}
            title="Switch this screen between light and dark (only for you)"
            onClick={() => setMode(canvasMode === "light" ? "dark" : "light")}
          >
            {canvasMode === "dark" ? (
              <Moon size={15} aria-hidden="true" />
            ) : (
              <Sun size={15} aria-hidden="true" />
            )}
            Dark mode
          </button>
          <ExportControls exporter={exporter} />
          <button type="button" aria-keyshortcuts="?" onClick={() => setShortcutsOpen(true)}>
            Shortcuts
          </button>
          <button
            type="button"
            aria-pressed={outlineOpen}
            aria-keyshortcuts="Control+\ Meta+\"
            title="List everything on the board (Ctrl+\)"
            onClick={() => setOutlineOpen((open) => !open)}
          >
            Outline
          </button>
          {actions}
        </div>
      </div>

      <OnboardingHint canEdit={canEdit} />

      {syncPhase === "joining" && (
        <p role="status" className="board-notices">
          Loading board...
          {total > 0 &&
            ` ${Math.min(loaded, total).toLocaleString()} of about ${total.toLocaleString()} items`}
        </p>
      )}
      {syncPhase === "error" && (
        <div role="alert" className="board-notices">
          <p>{syncError}</p>
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}

      <div className="board-body">
        <aside className="board-tools" aria-label="Tools">
          <Toolbar
            onUndo={() => historyRef.current?.undo()}
            onRedo={() => historyRef.current?.redo()}
          />
        </aside>

        <section className="board-canvas" aria-label="Whiteboard">
          <Whiteboard onReady={handleReady}>
            {engine && (
              <>
                <CursorLayer engine={engine} cursors={cursors} />
                <NoteColorDots
                  engine={engine}
                  store={store}
                  onPick={(noteColor) => controllerRef.current?.applyStyle({ noteColor })}
                />
                <TextEditor engine={engine} store={store} />
              </>
            )}
          </Whiteboard>
        </section>

        <aside className="board-side" aria-label="Panels">
          <details
            className="board-sheet"
            open={styleOpen}
            onToggle={(event) => setStyleOpen(event.currentTarget.open)}
          >
            <summary>Style</summary>
            <StylePanel
              store={store}
              onChange={(change) => controllerRef.current?.applyStyle(change)}
            />
          </details>
          {outlineOpen && (
            <OutlinePanel
              store={store}
              canEdit={canEdit}
              onSelect={(id) => controllerRef.current?.selectElement(id)}
              onClose={() => setOutlineOpen(false)}
            />
          )}
        </aside>
      </div>

      <p className="board-notices">{TOOL_BY_ID[activeTool]?.hint}</p>

      <Announcer />
      <PresenceToasts />
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}
