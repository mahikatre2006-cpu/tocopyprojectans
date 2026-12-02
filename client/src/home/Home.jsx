// The public home page at "/". Look and motion follow the OBLO studio template (measured from it);
// all content is Boardly's own. One fixed 3D canvas (story.js) sits behind the seven blocks.
import "@fontsource/anton/400.css";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import Lenis from "lenis";
import { useCallback, useEffect, useRef, useState } from "react";
import { Cursor, Hud, Nav, Toast } from "./Chrome.jsx";
import { SECTIONS } from "./content.js";
import Preloader, { PRE_KEY, preloaderWanted } from "./Preloader.jsx";
import { Clients, Contact, Footer, Hero, Manifesto, Process, Services, Work } from "./Sections.jsx";
import { createStory } from "./story.js";
import "./home.css";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function Home() {
  const [motionOn] = useState(() => !reduced());
  const [active, setActive] = useState(0);
  const [atFooter, setAtFooter] = useState(false);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState("");
  const [pre, setPre] = useState(preloaderWanted); // the opening screen, once per visit
  const [ready, setReady] = useState(() => !preloaderWanted());
  const [noGl, setNoGl] = useState(false);
  const canvas = useRef(null);
  const main = useRef(null);
  const story = useRef(null);

  // The 3D story behind everything.
  useEffect(() => {
    try {
      story.current = createStory(canvas.current, { reduced: !motionOn });
    } catch {
      setNoGl(true); // no WebGL: the blocks show their own colours instead
    }
    const onMode = (e) => story.current?.setMode(e.detail.mode, e.detail.instant);
    window.addEventListener("hm-mode", onMode);
    return () => {
      window.removeEventListener("hm-mode", onMode);
      story.current?.dispose();
      story.current = null;
    };
  }, [motionOn]);

  // Smooth scrolling.
  useEffect(() => {
    if (!motionOn) return undefined;
    // Softer than the default: the page glides to a stop instead of following every wheel notch.
    const lenis = new Lenis({ anchors: true, lerp: 0.075, wheelMultiplier: 0.9 });
    let frame;
    const tick = (t) => {
      lenis.raf(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      lenis.destroy();
    };
  }, [motionOn]);

  // Which block is behind 40 % of the window height: drives the navbar colours, the counter and the bar.
  useEffect(() => {
    let queued = false;
    const pick = () => {
      queued = false;
      const line = window.innerHeight * 0.4;
      let current = 0;
      SECTIONS.forEach((s, i) => {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= line) current = i;
      });
      setActive(current);
      const footer = document.querySelector(".hm-foot");
      setAtFooter(
        Boolean(footer) && footer.getBoundingClientRect().top < window.innerHeight * 0.85,
      );
      const max = document.documentElement.scrollHeight - window.innerHeight;
      // the side bar is drawn by CSS from this value: moving it does not re-render the page
      main.current?.style.setProperty(
        "--hm-progress",
        String(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0),
      );
    };
    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(pick);
    };
    pick();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  // The phone menu closes on Escape and locks the page behind it.
  useEffect(() => {
    document.body.classList.toggle("hm-lock", menu);
    const key = (e) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", key);
    return () => {
      document.body.classList.remove("hm-lock");
      window.removeEventListener("keydown", key);
    };
  }, [menu]);

  useEffect(() => {
    document.title = "Boardly | Boards you can touch";
  }, []);

  const showToast = useCallback((text) => {
    setToast(text);
    window.setTimeout(() => setToast(""), 2200);
  }, []);

  const theme = SECTIONS[active].theme;
  return (
    <main
      id="main-content"
      ref={main}
      tabIndex={-1}
      className={`hm${motionOn ? " hm--motion" : ""}${ready ? " is-ready" : ""}${noGl ? " no-gl" : ""}`}
    >
      {pre && (
        <Preloader
          finishing
          onReveal={() => setReady(true)}
          onDone={() => {
            try {
              sessionStorage.setItem(PRE_KEY, "1");
            } catch {
              /* ignore */
            }
            setPre(false);
          }}
        />
      )}
      <canvas id="gl" className="hm-gl" ref={canvas} aria-hidden="true" />
      <Nav active={active} footer={atFooter} menuOpen={menu} onMenu={() => setMenu((m) => !m)} />
      <Hud active={active} footer={atFooter} theme={theme} />
      <Hero />
      <Manifesto motionOn={motionOn} />
      <Services />
      <Work motionOn={motionOn} />
      <Process motionOn={motionOn} />
      <Clients motionOn={motionOn} />
      <Contact onToast={showToast} />
      <Footer />
      <Toast text={toast} />
      {motionOn && <Cursor />}
    </main>
  );
}
