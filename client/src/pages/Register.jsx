import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { fieldErrors, registerSchema } from "@boardly/shared";
import { AuthShell } from "../components/AuthShell.jsx";
import { Field } from "../components/Field.jsx";
import { ApiError } from "../lib/api.js";
import { safeNext } from "../lib/redirect.js";
import { useAuthStore } from "../store/authStore.js";

export default function Register() {
  const status = useAuthStore((s) => s.status);
  const register = useAuthStore((s) => s.register);
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [values, setValues] = useState({ displayName: "", email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (status === "loading") return <p role="status">Loading...</p>;
  if (status === "authenticated") return <Navigate to={next} replace />;

  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setFormError("");
    const parsed = registerSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});

    setSubmitting(true);
    try {
      await register(parsed.data); // success flips status -> the <Navigate> above redirects
    } catch (err) {
      if (err instanceof ApiError && err.code === "EMAIL_TAKEN") {
        setErrors({ email: "An account with this email already exists. Try logging in." });
      } else if (err instanceof ApiError && Object.keys(err.fieldErrors).length) {
        setErrors(err.fieldErrors);
      } else {
        setFormError(err.message);
      }
      setSubmitting(false);
    }
  }

  const query = params.get("next") ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <AuthShell
      title="Create your account"
      intro="Free, quick, and ready for your whole team."
      below={
        <>
          Already have an account? <Link to={`/login${query}`}>Log in</Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        <Field
          label="Display name"
          name="displayName"
          autoComplete="name"
          hint="Shown to collaborators next to your cursor."
          value={values.displayName}
          onChange={set("displayName")}
          error={errors.displayName}
        />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={set("email")}
          error={errors.email}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters, with a letter and a number."
          value={values.password}
          onChange={set("password")}
          error={errors.password}
        />
        {formError && <p role="alert">{formError}</p>}
        <button type="submit" disabled={submitting}>
          {submitting ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}
