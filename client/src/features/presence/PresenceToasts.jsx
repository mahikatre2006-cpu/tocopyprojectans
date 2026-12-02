import { usePresenceStore } from "../../store/presenceStore.js";

/**
 * The short "Alex joined" / "Alex left" messages (PRD M9-07). They fade away by themselves
 * (PresenceTracker removes them) and are announced politely to screen readers.
 */
export function PresenceToasts() {
  const toasts = usePresenceStore((state) => state.toasts);

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        left: 16,
        bottom: 16,
        display: "grid",
        gap: 4,
        pointerEvents: "none",
        zIndex: 20,
      }}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          style={{ background: "#222", color: "#eee", padding: "6px 10px", borderRadius: 6 }}
        >
          {toast.text}
        </div>
      ))}
    </div>
  );
}
