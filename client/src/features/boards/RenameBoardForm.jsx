import { useState } from "react";
import { fieldErrors, renameBoardSchema } from "@boardly/shared";
import { Field } from "../../components/Field.jsx";
import { renameBoard } from "../../lib/boards.js";

/**
 * Rename form shown to the board's owner.
 * `onRenamed(board)` is called with the updated board; `onCancel()` closes the form (Esc also cancels).
 */
export function RenameBoardForm({ board, onRenamed, onCancel }) {
  const [name, setName] = useState(board.name);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    const parsed = renameBoardSchema.safeParse({ name });
    if (!parsed.success) return setError(fieldErrors(parsed.error).name);

    setSaving(true);
    try {
      onRenamed(await renameBoard(board.id, parsed.data.name));
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(event) => event.key === "Escape" && onCancel()}
      noValidate
    >
      <Field
        label="Board name"
        name="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={error}
        autoComplete="off"
        autoFocus
      />
      <button type="submit" disabled={saving}>
        {saving ? "Saving..." : "Save name"}
      </button>{" "}
      <button type="button" onClick={onCancel} disabled={saving}>
        Cancel
      </button>
    </form>
  );
}
