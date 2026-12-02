import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { Mark } from "../home/Shapes.jsx";
import { useAuthStore } from "../store/authStore.js";

/**
 * The bar at the top of every page except the home page and the board: the Boardly mark on the left,
 * and on the right where you can go (boards, profile, log out) or how to get in (log in, get started).
 * The log-in and register pages already link to each other, so they show only the mark.
 */
export default function PageNav() {
  const signedIn = useAuthStore((s) => s.status === "authenticated");
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const path = useLocation().pathname;
  const onAuthPage = path === "/login" || path === "/register";

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <header className="pg-nav">
      <Link className="pg-logo" to="/" aria-label="Boardly, home">
        <Mark />
        <span>boardly</span>
      </Link>
      {!onAuthPage && (
        <nav aria-label="Account">
          {signedIn ? (
            <>
              <NavLink to="/boards">Boards</NavLink>
              <NavLink to="/profile">Profile</NavLink>
              <button type="button" onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : (
            <>
              <Link to="/login">Log in</Link>
              <Link className="pg-pill" to="/register">
                Get started
              </Link>
            </>
          )}
        </nav>
      )}
    </header>
  );
}
