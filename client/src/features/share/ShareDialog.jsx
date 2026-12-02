import { useState } from "react";
import { Modal } from "../../components/Modal.jsx";
import { InvitesPanel } from "./InvitesPanel.jsx";
import { MembersPanel } from "./MembersPanel.jsx";

/**
 * The owner's "Share" window: one tab to invite people, one to manage who is already on the board.
 * Show it by rendering it; `onClose` is called when the user closes it.
 */
export function ShareDialog({ board, onClose }) {
  const [tab, setTab] = useState("invites"); // "invites" | "people"

  return (
    <Modal title={`Share "${board.name}"`} onClose={onClose}>
      <p>
        <button type="button" aria-pressed={tab === "invites"} onClick={() => setTab("invites")}>
          Invite people
        </button>{" "}
        <button type="button" aria-pressed={tab === "people"} onClick={() => setTab("people")}>
          People on this board
        </button>
      </p>

      {tab === "invites" ? (
        <InvitesPanel boardId={board.id} />
      ) : (
        <MembersPanel boardId={board.id} />
      )}

      <p>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </p>
    </Modal>
  );
}
