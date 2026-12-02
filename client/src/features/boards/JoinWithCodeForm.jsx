import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { inviteCodeSchema } from "@boardly/shared";
import { Field } from "../../components/Field.jsx";

/**
 * "Join with a room code". The typed code is cleaned up (spaces, dashes, lower case) and checked,
 * then the user is sent to the normal join page, which shows what they are about to join.
 */
export function JoinWithCodeForm() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  function handleSubmit(event) {
    event.preventDefault();

    const parsed = inviteCodeSchema.safeParse(code);
    if (!parsed.success) return setError(parsed.error.issues[0].message);

    setError("");
    navigate(`/join/${parsed.data}`);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <h2>Join with a room code</h2>
      <Field
        label="Room code"
        name="code"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        hint="For example K7Q2M-9XPA4."
        error={error}
        autoComplete="off"
      />
      <button type="submit">Continue</button>
    </form>
  );
}
