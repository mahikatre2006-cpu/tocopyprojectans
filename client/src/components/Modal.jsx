import { useEffect, useId, useRef } from "react";

/**
 * A pop-up window built on the browser's own <dialog> element, which already blocks the page
 * behind it, keeps keyboard focus inside, and closes on Esc.
 *
 * Show it by rendering it, hide it by not rendering it:
 *
 *   {open && (
 *     <Modal title="Share this board" onClose={() => setOpen(false)}>
 *       ...content...
 *     </Modal>
 *   )}
 *
 * `onClose` runs when the user presses Esc. Set `closeDisabled` to ignore Esc (for example while
 * a request is running). When the window closes, keyboard focus goes back to the button that
 * opened it.
 */
export function Modal({ title, onClose, closeDisabled = false, children }) {
  const dialogRef = useRef(null);
  const titleId = useId();

  // Open as a modal as soon as it appears on screen; close it when it is removed.
  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement; // what had focus before the dialog opened
    if (!dialog.open) dialog.showModal();
    return () => {
      dialog.close();
      // Give focus back to what opened the dialog (PRD M13-06). The browser would do it itself,
      // but by now the dialog has already been removed from the page, so it cannot.
      if (opener && opener !== document.body && opener.isConnected) opener.focus?.();
    };
  }, []);

  function handleEscape(event) {
    event.preventDefault(); // we decide whether to close, by (not) removing the component
    if (!closeDisabled) onClose();
  }

  return (
    <dialog ref={dialogRef} aria-labelledby={titleId} onCancel={handleEscape}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}
