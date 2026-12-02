import { useCallback, useEffect, useState } from "react";
import { changeMemberRole, listMembers, removeMember } from "../../lib/members.js";

const ROLE_LABELS = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

/**
 * The "People" tab of the Share dialog (owner only): everyone on the board, with a role picker
 * and a Remove button for each person except the owner.
 */
export function MembersPanel({ boardId }) {
  const [members, setMembers] = useState(null); // null = still loading
  const [loadError, setLoadError] = useState("");
  const [busyId, setBusyId] = useState(null); // the member a request is running for
  const [confirmingId, setConfirmingId] = useState(null); // the member we are asking "remove?" about
  const [notice, setNotice] = useState("");

  const loadMembers = useCallback(async () => {
    try {
      setMembers(await listMembers(boardId));
      setLoadError("");
    } catch (err) {
      setLoadError(err.message);
    }
  }, [boardId]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  async function handleRoleChange(member, role) {
    setBusyId(member.userId);
    setNotice("");
    try {
      const updated = await changeMemberRole(boardId, member.userId, role);
      setMembers((list) =>
        list.map((m) => (m.userId === updated.userId ? { ...m, role: updated.role } : m)),
      );
      setNotice(`${member.displayName} is now ${ROLE_LABELS[updated.role]}.`);
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(member) {
    setBusyId(member.userId);
    setNotice("");
    try {
      await removeMember(boardId, member.userId);
      setMembers((list) => list.filter((m) => m.userId !== member.userId));
      setNotice(
        `${member.displayName} was removed from the board. If the invite link they used is still ` +
          "active they could join again with it - revoke the link under 'Invite people' to prevent that.",
      );
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusyId(null);
      setConfirmingId(null);
    }
  }

  return (
    <section aria-label="People on this board">
      {notice && <p role="status">{notice}</p>}
      {loadError && (
        <p role="alert">
          {loadError}{" "}
          <button type="button" onClick={loadMembers}>
            Try again
          </button>
        </p>
      )}
      {!loadError && members === null && <p role="status">Loading people...</p>}

      <ul>
        {members?.map((member) => (
          <li key={member.userId}>
            <strong>{member.displayName}</strong>{" "}
            {member.role === "owner" ? (
              <span>(Owner)</span>
            ) : (
              <>
                <select
                  value={member.role}
                  disabled={busyId === member.userId}
                  onChange={(event) => handleRoleChange(member, event.target.value)}
                  aria-label={`Role for ${member.displayName}`}
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>{" "}
                {confirmingId === member.userId ? (
                  <>
                    Remove {member.displayName}?{" "}
                    <button
                      type="button"
                      onClick={() => handleRemove(member)}
                      disabled={busyId === member.userId}
                    >
                      Yes, remove
                    </button>{" "}
                    <button type="button" onClick={() => setConfirmingId(null)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmingId(member.userId)}>
                    Remove
                  </button>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
