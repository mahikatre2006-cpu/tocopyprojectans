import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "../store/authStore.js";
import { SessionExpiredDialog } from "./SessionExpiredDialog.jsx";

/**
 * Route guard. Unauthenticated visitors go to /login and come back to the page they asked for
 * (including /join/:code links) after signing in. If the login runs out while the app is open, the
 * page stays and a dialog asks for the password again (the work on screen is not lost).
 */
export default function RequireAuth() {
  const status = useAuthStore((s) => s.status);
  const expired = useAuthStore((s) => s.expired);
  const location = useLocation();

  const bootstrap = useAuthStore((s) => s.bootstrap);
  if (status === "loading") return <p role="status">Loading...</p>;
  if (status === "unavailable") {
    return (
      <main id="main-content" tabIndex={-1} role="alert" className="notice">
        <h1>Cannot reach the server</h1>
        <p>
          Your session is probably fine; the server is not answering right now. Check your
          connection and try again.
        </p>
        <button type="button" className="pg-cta" onClick={bootstrap}>
          Try again
        </button>
      </main>
    );
  }
  if (status === "anonymous" && expired) {
    return (
      <>
        <Outlet />
        <SessionExpiredDialog />
      </>
    );
  }
  if (status !== "authenticated") {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <Outlet />;
}
