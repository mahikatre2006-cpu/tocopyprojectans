import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ApiError } from "../lib/api.js";
import { useAuthStore } from "../store/authStore.js";
import { Modal } from "./Modal.jsx";

/**
 * Shown on top of the page when the login can no longer be renewed while the app is in use
 * (PRD M13-07). The page underneath stays exactly as it is - a board with unsent changes keeps
 * them - and signing in again carries on where the person was.
 */
export function SessionExpiredDialog() {
  const login = useAuthStore((state) => state.login);
  const lastEmail = useAuthStore((state) => state.lastEmail);
  const location = useLocation();
  const [email, setEmail] = useState(lastEmail ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef(null);
  const emailRef = useRef(null);

  // The native dialog moves focus to its first field after React has rendered, so ask for focus
  // here, after the dialog has opened: the password if the email is already known, else the email.
  useEffect(() => {
    (lastEmail ? passwordRef : emailRef).current?.focus();
  }, [lastEmail]);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login({ email, password }); // success removes this dialog (the session is back)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in. Try again.");
      setBusy(false);
    }
  }

  const next = encodeURIComponent(location.pathname + location.search);

  return (
    <Modal title="Your session has expired" onClose={() => {}} closeDisabled>
      <p>
        For your security you were signed out. Sign in again to carry on - what you were working on
        is still here.
      </p>
      <form onSubmit={submit}>
        <p>
          <label>
            Email{" "}
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              ref={emailRef}
            />
          </label>
        </p>
        <p>
          <label>
            Password{" "}
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              ref={passwordRef}
            />
          </label>
        </p>
        {error && <p role="alert">{error}</p>}
        <p>
          <button type="submit" disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </button>{" "}
          <Link to={`/login?next=${next}`}>Use the login page instead</Link>
        </p>
      </form>
    </Modal>
  );
}
