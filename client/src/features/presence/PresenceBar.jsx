import { useState } from "react";
import { changeMemberRole } from "../../lib/members.js";
import { usePresenceStore } from "../../store/presenceStore.js";
import { ROLE_NAMES, initialsOf } from "./people.js";

const MAX_AVATARS = 5;

/** A person's initials in their colour. `title` is the tooltip: name and role. */
function Avatar({ person }) {
  const label = `${person.displayName}, ${ROLE_NAMES[person.role] ?? person.role}`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 28,
        height: 28,
        borderRadius: "50%",
        background: person.color,
        color: "#0B0B0B",
        fontSize: 12,
        fontWeight: 700,
      }}
    >
      {initialsOf(person.displayName)}
    </span>
  );
}

/**
 * Who is on the board (PRD M9-06): up to five avatars, and a button that opens the full list.
 * The owner sees "Make editor / Make viewer" next to everyone else in that list; it uses the same
 * member API as the Share dialog, and the new role reaches everybody live through the socket.
 */
export function PresenceBar({ boardId, isOwner }) {
  const people = usePresenceStore((state) => state.people);
  const you = usePresenceStore((state) => state.you);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  if (people.length === 0) return null;
  const extra = people.length - MAX_AVATARS;

  async function setRole(person, role) {
    setBusyId(person.userId);
    setError("");
    try {
      await changeMemberRole(boardId, person.userId, role);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="presence-bar"
      role="group"
      aria-label="People on this board"
      onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
    >
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", gap: 4 }}>
        {people.slice(0, MAX_AVATARS).map((person) => (
          <li key={person.userId}>
            <Avatar person={person} />
          </li>
        ))}
        <li>
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${extra > 0 ? `+${extra}` : "People"} - show everyone on this board`}
            onClick={() => setOpen((value) => !value)}
          >
            {extra > 0 ? `+${extra}` : "People"}
          </button>
        </li>
      </ul>

      {open && (
        <div className="popover" role="region" aria-label="Everyone on this board">
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {people.map((person) => {
              const isYou = person.userId === you?.userId;
              const canChange = isOwner && !isYou && person.role !== "owner";
              const other = person.role === "editor" ? "viewer" : "editor";
              return (
                <li key={person.userId} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <Avatar person={person} />
                  <span>
                    {person.displayName}
                    {isYou && " (you)"} - {ROLE_NAMES[person.role] ?? person.role}
                  </span>
                  {canChange && (
                    <button
                      type="button"
                      disabled={busyId === person.userId}
                      onClick={() => setRole(person, other)}
                    >
                      Make {other}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {error && <p role="alert">{error}</p>}
          <button type="button" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
