import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { fieldErrors, loginSchema } from "@boardly/shared";
import { AuthShell } from "../components/AuthShell.jsx";
import { Field } from "../components/Field.jsx";
import { ApiError } from "../lib/api.js";
import { safeNext } from "../lib/redirect.js";
import { useAuthStore } from "../store/authStore.js";

export default function Login() {
  const status = useAuthStore((s) => s.status);
  const login = useAuthStore((s) => s.login);
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [values, setValues] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (status === "loading") return <p role="status">Loading...</p>;
  if (status === "authenticated") return <Navigate to={next} replace />;

  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setFormError("");
    const parsed = loginSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});

    setSubmitting(true);
    try {
      await login(parsed.data); // success flips status -> the <Navigate> above redirects
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length)
        setErrors(err.fieldErrors);
      else setFormError(err.message);
      setSubmitting(false);
    }
  }

  const query = params.get("next") ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <AuthShell
      title="Log in"
      intro="Pick up where your boards left off."
      below={
        <>
          New to Boardly? <Link to={`/register${query}`}>Create an account</Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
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
          autoComplete="current-password"
          value={values.password}
          onChange={set("password")}
          error={errors.password}
        />
        {formError && <p role="alert">{formError}</p>}
        <button type="submit" disabled={submitting}>
          {submitting ? "Logging in..." : "Log in"}
        </button>
      </form>
    </AuthShell>
  );
}
