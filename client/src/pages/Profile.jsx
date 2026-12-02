import { useState } from "react";
import { Link } from "react-router-dom";
import { fieldErrors, profileUpdateSchema } from "@boardly/shared";
import { Field } from "../components/Field.jsx";
import { ApiError } from "../lib/api.js";
import { useAuthStore } from "../store/authStore.js";

/** Display name and password. (Becomes a dialog when the design system lands in M17.) */
export default function Profile() {
  const user = useAuthStore((s) => s.user);
  const updateProfile = useAuthStore((s) => s.updateProfile);

  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "" });
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState({ saving: null, message: "" });

  async function save(section, payload) {
    const parsed = profileUpdateSchema.safeParse(payload);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setStatus({ saving: section, message: "" });

    try {
      await updateProfile(parsed.data);
      if (section === "password") setPasswords({ currentPassword: "", newPassword: "" });
      setStatus({
        saving: null,
        message:
          section === "password" ? "Password changed. Other devices were signed out." : "Saved.",
      });
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length)
        setErrors(err.fieldErrors);
      else setErrors({ _form: err.message });
      setStatus({ saving: null, message: "" });
    }
  }

  return (
    <main id="main-content" tabIndex={-1} className="prof">
      <header className="prof-head">
        <h1>Profile</h1>
        <p>Email: {user?.email}</p>
        <p>
          <Link to="/boards">Back to boards</Link>
        </p>
      </header>

      <div className="prof-grid">
        <form
          className="pg-card"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save("name", { displayName });
          }}
        >
          <h2>Display name</h2>
          <Field
            label="Display name"
            name="displayName"
            autoComplete="name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            error={errors.displayName}
          />
          <button type="submit" disabled={status.saving === "name"}>
            {status.saving === "name" ? "Saving..." : "Save name"}
          </button>
        </form>

        <form
          className="pg-card"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save("password", passwords);
          }}
        >
          <h2>Change password</h2>
          <Field
            label="Current password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            value={passwords.currentPassword}
            onChange={(e) => setPasswords((p) => ({ ...p, currentPassword: e.target.value }))}
            error={errors.currentPassword}
          />
          <Field
            label="New password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters, with a letter and a number."
            value={passwords.newPassword}
            onChange={(e) => setPasswords((p) => ({ ...p, newPassword: e.target.value }))}
            error={errors.newPassword}
          />
          <button type="submit" disabled={status.saving === "password"}>
            {status.saving === "password" ? "Changing..." : "Change password"}
          </button>
        </form>
      </div>

      {errors._form && (
        <p role="alert" className="prof-msg">
          {errors._form}
        </p>
      )}
      {status.message && (
        <p role="status" className="prof-msg">
          {status.message}
        </p>
      )}
    </main>
  );
}
