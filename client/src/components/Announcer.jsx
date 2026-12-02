import { useAnnounceStore } from "../store/announceStore.js";

/** The hidden live region that speaks announce(...) messages to screen readers. */
export function Announcer() {
  const message = useAnnounceStore((state) => state.message);
  const count = useAnnounceStore((state) => state.count);

  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {message}
      {/* An invisible character that alternates, so the same message twice is announced twice. */}
      {count % 2 === 1 ? "​" : ""}
    </div>
  );
}
