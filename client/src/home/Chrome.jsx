// The parts that stay on screen while you scroll: the navbar (and its phone menu), the scroll hint,
// the "01 / 07" counter, the side progress bar, the yellow cursor dot and the little toast.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuthStore } from "../store/authStore.js";
import { DARK_TEXT_THEMES, NAV, SECTIONS } from "./content.js";
import { Mark } from "./Shapes.jsx";

export function Nav({ active, footer, menuOpen, onMenu }) {
  const signedIn = useAuthStore((s) => s.status === "authenticated");
  const theme = footer ? "ink" : SECTIONS[active].theme;
  const onYellow = theme === "yellow";
  const dark = DARK_TEXT_THEMES.includes(theme) && !menuOpen;
  return (
    <>
      <header
        className="hm-nav"
        data-theme={theme}
        style={{ "--nav-fg": dark ? "#101A5C" : "#fff" }}
      >
        <a className="hm-logo" href="#hero" aria-label="Boardly, back to the top">
          <Mark className="hm-logo__mark" />
          <span>boardly</span>
        </a>
        <nav className="hm-links" aria-label="Main">
          {NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={SECTIONS[active].id === item.go ? "on" : ""}
            >
              {item.label}
            </a>
          ))}
        </nav>
        {!signedIn && (
          <Link to="/login" className="hm-login">
            Log in
          </Link>
        )}
        <Link
          to={signedIn ? "/boards" : "/register"}
          className={`hm-pill${onYellow ? " is-ink" : ""}`}
        >
          <span>{signedIn ? "Open boards" : "Get started"}</span>
        </Link>
        <button
          type="button"
          className="hm-burger"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={onMenu}
        >
          <i />
          <i />
        </button>
      </header>
      <div className={`hm-menu${menuOpen ? " on" : ""}`} aria-hidden={!menuOpen}>
        <div className="hm-menu__bg">
          <i />
          <i />
          <i />
        </div>
        <nav className="hm-menu__links" aria-label="Menu">
          {[
            ...NAV,
            {
              label: signedIn ? "Open boards" : "Get started",
              href: signedIn ? "/boards" : "/register",
              route: true,
            },
          ].map((item, i) =>
            item.route ? (
              <Link key={item.href} to={item.href} tabIndex={menuOpen ? 0 : -1}>
                <small>{String(i + 1).padStart(2, "0")}</small>
                {item.label}
              </Link>
            ) : (
              <a key={item.href} href={item.href} tabIndex={menuOpen ? 0 : -1} onClick={onMenu}>
                <small>{String(i + 1).padStart(2, "0")}</small>
                {item.label}
              </a>
            ),
          )}
        </nav>
      </div>
    </>
  );
}

export function Hud({ active, footer, theme }) {
  const pad = (n) => String(n).padStart(2, "0");
  const past = active > 0;
  return (
    <div
      className={`hm-hud${past ? " past-hero" : ""}${footer ? " is-hidden" : ""}`}
      aria-hidden="true"
      style={{ "--nav-fg": DARK_TEXT_THEMES.includes(theme) ? "#101A5C" : "#fff" }}
    >
      <div className="hm-hud-scroll">
        <i />
        <span>Scroll</span>
      </div>
      <div className="hm-hud-count">
        <span className="hc-cur">
          <b style={{ transform: `translateY(${-active * (100 / SECTIONS.length)}%)` }}>
            {SECTIONS.map((_, i) => (
              <em key={i}>{pad(i + 1)}</em>
            ))}
          </b>
        </span>
        / {pad(SECTIONS.length)}
      </div>
      <div className="hm-hud-bar">
        <i style={{ transform: "scaleY(var(--hm-progress, 0))" }} />
      </div>
    </div>
  );
}

/** A yellow dot that trails the pointer, grows over things you can click and can carry a small label. */
export function Cursor() {
  const dot = useRef(null);
  const [label, setLabel] = useState("");
  const [poke, setPoke] = useState(false); // the pointer is over a piece of the 3D sculpture
  const [kind, setKind] = useState("");
  const pos = useRef({ x: -100, y: -100, tx: -100, ty: -100 });

  useEffect(() => {
    if (!window.matchMedia("(hover: hover)").matches) return undefined;
    document.documentElement.classList.add("hm-has-cursor");
    const move = (e) => {
      pos.current.tx = e.clientX;
      pos.current.ty = e.clientY;
      const el = e.target.closest?.("[data-cursor], a, button, input, textarea, label");
      const c = el?.dataset?.cursor;
      setKind(c === "drag" ? "grab" : el ? "big" : "");
      setLabel(c === "drag" ? "Drag" : c === "view" ? "View" : "");
    };
    window.addEventListener("pointermove", move);
    const hover = (e) => setPoke(e.detail.over);
    window.addEventListener("hm-hover", hover);
    let raf;
    const tick = () => {
      const p = pos.current;
      p.x += (p.tx - p.x) * 0.22;
      p.y += (p.ty - p.y) * 0.22;
      if (dot.current) dot.current.style.transform = `translate(${p.x}px, ${p.y}px)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("hm-hover", hover);
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove("hm-has-cursor");
    };
  }, []);

  return (
    <div
      className={`hm-cursor ${poke ? "" : kind}${poke || label ? " lbl" : ""}`}
      ref={dot}
      aria-hidden="true"
    >
      <i />
      <span>{poke ? "Poke" : label}</span>
    </div>
  );
}

export function Toast({ text }) {
  return (
    <div className={`hm-toast${text ? " on" : ""}`} role="status">
      {text}
    </div>
  );
}
