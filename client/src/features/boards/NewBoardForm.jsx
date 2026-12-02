import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createBoardSchema, fieldErrors } from "@boardly/shared";
import { Field } from "../../components/Field.jsx";
import { createBoard } from "../../lib/boards.js";
import { toast } from "../../store/toastStore.js";

/** "New board" form. On success the user is taken straight into the board they created. */
export function NewBoardForm() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    // Check the name in the browser first (the server checks again - never trust the client).
    const parsed = createBoardSchema.safeParse({ name });
    if (!parsed.success) return setError(fieldErrors(parsed.error).name);

    setSubmitting(true);
    try {
      const board = await createBoard(name);
      toast("Board created.");
      navigate(`/board/${board.id}`);
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h2>New board</h2>
      <Field
        label="Board name (optional)"
        name="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        hint='Leave empty for "Untitled board".'
        error={error}
        autoComplete="off"
      />
      <button type="submit" disabled={submitting}>
        {submitting ? "Creating..." : "Create board"}
      </button>
    </form>
  );
}
