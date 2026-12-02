import { useToastStore } from "../store/toastStore.js";

/**
 * Shows the messages from toastStore (PRD M13-04). One polite live region holds them all, so a
 * screen reader reads each new message once. Errors are marked with a data attribute for styling.
 */
export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);
  const pause = useToastStore((state) => state.pause);
  const resume = useToastStore((state) => state.resume);

  return (
    <div className="toaster" role="status" aria-live="polite" aria-relevant="additions">
      {toasts.map((item) => (
        <div
          key={item.id}
          className="toast"
          data-kind={item.kind}
          onMouseEnter={() => pause(item.id)}
          onMouseLeave={() => resume(item.id)}
          onFocus={() => pause(item.id)}
          onBlur={() => resume(item.id)}
        >
          <p>{item.text}</p>
          <button type="button" onClick={() => dismiss(item.id)} aria-label="Dismiss message">
            Dismiss
          </button>
        </div>
      ))}
    </div>
  );
}
