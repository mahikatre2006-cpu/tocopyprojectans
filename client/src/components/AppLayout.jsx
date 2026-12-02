import "@fontsource/anton/400.css";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { checkBrowserSupport } from "../lib/browserSupport.js";
import Preloader, { preloaderWanted } from "../home/Preloader.jsx";
import "../styles/board.css";
import "../styles/pages.css";
import PageNav from "./PageNav.jsx";
import { Toaster } from "./Toaster.jsx";

// The home page and the whiteboard have their own look; every other page gets the shared one.
const ownLook = (path) => path === "/" || path.startsWith("/board/") || path.startsWith("/_canvas");

// The colour field behind each page (styles/pages.css reads it from <body data-pg="...">).
const toneFor = (path) =>
  path === "/login"
    ? "blue"
    : path === "/register"
      ? "coral"
      : path === "/boards"
        ? "cream"
        : path === "/profile"
          ? "yellow"
          : path.startsWith("/join/")
            ? "navy"
            : "blue";

/**
 * What every page shares (PRD M13):
 *   - a "Skip to main content" link, the first thing a keyboard user reaches,
 *   - a notice when the browser lacks something the whiteboard needs (M13-10),
 *   - focus moved to the page content after navigating, so screen readers start at the new page,
 *   - the message area (toasts) and a loading message while a page's code is fetched.
 */
export default function AppLayout() {
  const support = useMemo(() => checkBrowserSupport(), []);
  const location = useLocation();
  const first = useRef(true);
  const themed = !ownLook(location.pathname);
  const onBoard = location.pathname.startsWith("/board/");

  const tone = toneFor(location.pathname);
  useLayoutEffect(() => {
    document.body.classList.toggle("pg", themed);
    if (themed) document.body.dataset.pg = tone;
    return () => {
      document.body.classList.remove("pg");
      delete document.body.dataset.pg;
    };
  }, [themed, tone]);

  // The whiteboard chrome gets only a light colour change (styles/board.css).
  useLayoutEffect(() => {
    document.body.classList.toggle("bd", onBoard);
    return () => document.body.classList.remove("bd");
  }, [onBoard]);

  useEffect(() => {
    if (first.current) {
      first.current = false; // do not steal focus when the app first opens
      return;
    }
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, [location.pathname]);

  function skipToContent(event) {
    event.preventDefault();
    document.getElementById("main-content")?.focus();
  }

  return (
    <>
      <a className="skip-link" href="#main-content" onClick={skipToContent}>
        Skip to main content
      </a>

      {!support.supported && (
        <p role="alert" className="notice-banner">
          Your browser is missing {support.missing.join(", ")}, which Boardly needs. Please use a
          current version of Chrome, Edge, Firefox or Safari.
        </p>
      )}

      {themed && (
        <>
          <div className="pg-deco" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <PageNav />
        </>
      )}

      <Suspense
        fallback={
          location.pathname === "/" && preloaderWanted() ? (
            <Preloader />
          ) : (
            <main id="main-content" tabIndex={-1}>
              <p role="status">Loading...</p>
            </main>
          )
        }
      >
        <Outlet />
      </Suspense>
      <Toaster />
    </>
  );
}
