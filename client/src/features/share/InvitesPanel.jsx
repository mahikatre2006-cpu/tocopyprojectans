import { useCallback, useEffect, useState } from "react";
import { createInviteSchema, fieldErrors } from "@boardly/shared";
import { Field } from "../../components/Field.jsx";
import { copyToClipboard } from "../../lib/clipboard.js";
import { createInvite, listInvites, revokeInvite } from "../../lib/invites.js";

const ROLE_LABELS = { editor: "Editor", viewer: "Viewer" };
const STATUS_LABELS = {
  active: "Active",
  expired: "Expired",
  revoked: "Revoked",
  exhausted: "Used up",
};
const EXPIRY_CHOICES = [
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "never", label: "Never" },
];

/** "K7Q2M9XPA4" -> "K7Q2M-9XPA4" (easier to read and to type) */
const prettyCode = (code) => `${code.slice(0, 5)}-${code.slice(5)}`;

function describeUses(invite) {
  return invite.maxUses == null
    ? `Used ${invite.useCount} time(s), no limit`
    : `Used ${invite.useCount} of ${invite.maxUses}`;
}

function describeExpiry(invite) {
  return invite.expiresAt
    ? `Expires ${new Date(invite.expiresAt).toLocaleString()}`
    : "Never expires";
}

/**
 * The "Invite people" tab of the Share dialog (owner only):
 * a form to create an invite, and the list of existing invites with copy / revoke buttons.
 */
export function InvitesPanel({ boardId }) {
  const [invites, setInvites] = useState(null); // null = still loading
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({ role: "viewer", expiry: "7", maxUses: "" });
  const [formErrors, setFormErrors] = useState({});
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState(""); // short feedback such as "Link copied."

  const loadInvites = useCallback(async () => {
    try {
      setInvites(await listInvites(boardId));
      setLoadError("");
    } catch (err) {
      setLoadError(err.message);
    }
  }, [boardId]);

  useEffect(() => {
    loadInvites();
  }, [loadInvites]);

  const setField = (name) => (event) => setForm((f) => ({ ...f, [name]: event.target.value }));

  async function handleCreate(event) {
    event.preventDefault();
    setNotice("");

    // Turn the form's text values into what the server expects, then check them.
    const parsed = createInviteSchema.safeParse({
      role: form.role,
      expiresInDays: form.expiry === "never" ? null : Number(form.expiry),
      maxUses: form.maxUses.trim() === "" ? null : Number(form.maxUses),
    });
    if (!parsed.success) return setFormErrors(fieldErrors(parsed.error));
    setFormErrors({});

    setCreating(true);
    try {
      const invite = await createInvite(boardId, parsed.data);
      setInvites((list) => [invite, ...(list ?? [])]);
      setNotice("Invite created. Copy the link or the room code below and send it.");
    } catch (err) {
      setFormErrors({ _form: err.message });
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy(text, what) {
    const copied = await copyToClipboard(text);
    setNotice(
      copied
        ? `${what} copied.`
        : `Could not copy automatically - please copy the ${what} by hand.`,
    );
  }

  async function handleRevoke(invite) {
    try {
      await revokeInvite(boardId, invite.id);
      await loadInvites();
      setNotice("Invite revoked. People who already joined keep their access.");
    } catch (err) {
      setNotice(err.message);
    }
  }

  return (
    <section aria-label="Invite people">
      <form onSubmit={handleCreate} noValidate>
        <h3>New invite</h3>

        <p>
          <label>
            Role{" "}
            <select value={form.role} onChange={setField("role")}>
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
          </label>
          <br />
          {form.role === "editor"
            ? "Editors can draw and edit everything on the board."
            : "Viewers can look at the board but cannot change anything."}
          {formErrors.role && <span role="alert"> {formErrors.role}</span>}
        </p>

        <p>
          <label>
            Link lasts{" "}
            <select value={form.expiry} onChange={setField("expiry")}>
              {EXPIRY_CHOICES.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          {formErrors.expiresInDays && <span role="alert"> {formErrors.expiresInDays}</span>}
        </p>

        <Field
          label="Maximum number of people (optional)"
          name="maxUses"
          type="number"
          min="1"
          value={form.maxUses}
          onChange={setField("maxUses")}
          error={formErrors.maxUses}
        />

        {formErrors._form && <p role="alert">{formErrors._form}</p>}
        <button type="submit" disabled={creating}>
          {creating ? "Creating..." : "Create invite"}
        </button>
      </form>

      {notice && <p role="status">{notice}</p>}

      <h3>Existing invites</h3>
      {loadError && (
        <p role="alert">
          {loadError}{" "}
          <button type="button" onClick={loadInvites}>
            Try again
          </button>
        </p>
      )}
      {!loadError && invites === null && <p role="status">Loading invites...</p>}
      {invites?.length === 0 && <p>No invites yet.</p>}

      <ul>
        {invites?.map((invite) => (
          <li key={invite.id}>
            <strong>{ROLE_LABELS[invite.role]}</strong> - {STATUS_LABELS[invite.status]}
            <br />
            Room code: <code>{prettyCode(invite.code)}</code>
            <br />
            Link: <code>{invite.link}</code>
            <br />
            {describeUses(invite)} · {describeExpiry(invite)}
            <br />
            {invite.status === "active" && (
              <>
                <button type="button" onClick={() => handleCopy(invite.link, "Link")}>
                  Copy link
                </button>{" "}
                <button type="button" onClick={() => handleCopy(invite.code, "Room code")}>
                  Copy room code
                </button>{" "}
                <button type="button" onClick={() => handleRevoke(invite)}>
                  Revoke
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
