// The seven blocks of the home page, then the footer and the case window. Layout and sizes follow the
// OBLO template (a 2048 x 1152 design grid, unit --u in home.css); the words are Boardly's own.
// Scroll-driven parts use Framer Motion. With "reduced motion" everything is simply shown.
import {
  motion,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useTransform,
} from "framer-motion";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  CLIENTS,
  CONTACT,
  FOOTER,
  HERO,
  MANIFESTO,
  MARQUEE,
  PROCESS,
  RECOGNITION,
  SERVICES,
  WORK,
} from "./content.js";
import { CaseArt, LineIcon } from "./Shapes.jsx";

const Arrow = ({ w = 37, h = 24 }) => (
  <svg
    viewBox="0 0 37 24"
    width={w}
    height={h}
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M2 12h31M23 3l10 9-10 9" />
  </svg>
);
const Kicker = ({ n, children }) => (
  <p className="hm-kicker">
    <b>({n})</b> {children}
  </p>
);

/** Splits text into letters that can fly in one by one (each gets a small random tilt). */
function Chars({ text }) {
  let n = 0;
  const words = text.split(" ");
  return words.map((word, wi) => (
    <Fragment key={wi}>
      <span className="hm-w">
        {[...word].map((ch, i) => {
          const k = n++;
          return (
            <span
              key={i}
              className="hm-c"
              style={{ "--i": k, "--r": `${(((k * 7919) % 17) - 8) * 2.2}deg` }}
            >
              {ch}
            </span>
          );
        })}
      </span>
      {wi < words.length - 1 ? " " : ""}
    </Fragment>
  ));
}

/* 01 hero ----------------------------------------------------------------------------------- */
export function Hero() {
  return (
    <section className="hm-ch hm-hero" id="hero" data-bg="blue">
      <div className="hm-hero-in">
        <p className="hm-eyebrow">
          <Chars text={HERO.eyebrow} />
        </p>
        <h1 className="hm-hero-title" aria-label={HERO.title.join(" ")}>
          {HERO.title.map((line) => (
            <span key={line} className="ln" aria-hidden="true">
              <Chars text={line} />
            </span>
          ))}
        </h1>
        <p className="hm-hero-copy">
          {HERO.copy.map((l) => (
            <span key={l} className="l">
              {l}
            </span>
          ))}
        </p>
        <Link to="/register" className="hm-btn-y" data-cursor="big">
          <span>{HERO.cta}</span>
          <Arrow />
        </Link>
      </div>
    </section>
  );
}

/* 02 manifesto ------------------------------------------------------------------------------ */
function Word({ word, progress, from, to }) {
  const fill = useTransform(progress, [from, to], ["rgba(255,255,255,0)", "rgba(255,255,255,1)"]);
  return (
    <motion.span className="mw" style={{ WebkitTextFillColor: fill }}>
      {word}
    </motion.span>
  );
}
function Pop({ kind, progress, at }) {
  const scale = useTransform(progress, [at, at + 0.06], [0, 1]);
  const rotate = useTransform(progress, [at, at + 0.06], [-90, 0]);
  return <motion.i className={`hm-sh sh-${kind}`} style={{ scale, rotate }} aria-hidden="true" />;
}

export function Manifesto({ motionOn }) {
  const ref = useRef(null);
  const still = useMotionValue(1);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const progress = motionOn ? scrollYProgress : still;
  const words = MANIFESTO.parts.flatMap(([text]) => text.split(" "));
  let index = 0;
  return (
    <section
      className={`hm-ch hm-manifesto${motionOn ? " is-tall" : ""}`}
      id="manifesto"
      data-bg="blue"
      ref={ref}
    >
      <div className="hm-stick">
        <Kicker n="02">{MANIFESTO.kicker}</Kicker>
        <h2 className="hm-mf-text">
          {MANIFESTO.parts.map(([text, shape], pi) => (
            <span key={pi}>
              {text.split(" ").map((w) => {
                const i = index++;
                const from = 0.06 + (i / words.length) * 0.78;
                return (
                  <Word
                    key={i}
                    word={w.toUpperCase()}
                    progress={progress}
                    from={from}
                    to={from + 0.07}
                  />
                );
              })}
              {shape && (
                <Pop kind={shape} progress={progress} at={0.06 + (index / words.length) * 0.78} />
              )}
            </span>
          ))}
        </h2>
        <p className="hm-mf-foot">
          {MANIFESTO.foot.map((w, i) => (
            <span key={w} className="hm-mf-part">
              {i > 0 && <span className="hm-mf-arrow" />}
              {w}
            </span>
          ))}
        </p>
      </div>
    </section>
  );
}

/* 03 services ------------------------------------------------------------------------------- */
export function Services() {
  const [open, setOpen] = useState(null);
  return (
    <section className="hm-ch hm-services" id="services" data-bg="coral">
      <div className="hm-stick">
        <div className="hm-sv-head">
          <Kicker n="03">{SERVICES.kicker}</Kicker>
          <h2 className="hm-big-title" aria-label={SERVICES.title}>
            <span aria-hidden="true">
              <Chars text={SERVICES.title} />
            </span>
          </h2>
        </div>
        <div className="hm-sv-cards">
          {SERVICES.items.map((item, i) => (
            <article
              key={item.id}
              className={`hm-sv-card${open === i ? " open" : ""}`}
              data-cursor="big"
            >
              <div className="hm-sv-slot" />
              <h3>{item.title}</h3>
              <p>{item.text}</p>
              <ul>
                {item.list.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
              <button
                type="button"
                className="hm-sv-more"
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? null : i)}
              >
                <span>Learn more</span>
                <b>+</b>
              </button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* 04 work ----------------------------------------------------------------------------------- */
export function Work({ motionOn }) {
  const ref = useRef(null);
  const track = useRef(null);
  const [overflow, setOverflow] = useState(0);
  const [index, setIndex] = useState(0);
  const [openCase, setOpenCase] = useState(null);
  const [origin, setOrigin] = useState([50, 50]);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const x = useTransform(scrollYProgress, [0, 1], [0, -overflow]);
  const bar = useTransform(scrollYProgress, [0, 1], [0, 1]);
  useMotionValueEvent(scrollYProgress, "change", (v) =>
    setIndex(Math.min(WORK.cases.length - 1, Math.round(v * (WORK.cases.length - 1)))),
  );

  useLayoutEffect(() => {
    const measure = () =>
      setOverflow(
        motionOn && track.current ? Math.max(0, track.current.scrollWidth - window.innerWidth) : 0,
      );
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [motionOn]);

  const open = (i, e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setOrigin([
      ((r.left + r.width / 2) / window.innerWidth) * 100,
      ((r.top + r.height / 2) / window.innerHeight) * 100,
    ]);
    setOpenCase(i);
  };
  const pad = (n) => String(n).padStart(2, "0");

  return (
    <section
      className={`hm-ch hm-work${motionOn ? " is-tall" : ""}`}
      id="work"
      data-bg="cream"
      ref={ref}
      style={motionOn ? { height: `calc(100svh + ${overflow}px)` } : undefined}
    >
      <div className="hm-stick">
        <div className="hm-wk-head">
          <Kicker n="04">{WORK.kicker}</Kicker>
          <h2 className="hm-wk-title">
            {WORK.title.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </h2>
          <p className="hm-wk-count" aria-hidden="true">
            <b>{pad(index + 1)}</b> / {pad(WORK.cases.length)}
          </p>
        </div>
        <motion.div className="hm-wk-track" ref={track} style={motionOn ? { x } : undefined}>
          {WORK.cases.map((c, i) => (
            <article
              key={c.id}
              className="hm-case"
              style={{ "--c": c.bg, "--t": c.fg }}
              data-cursor="view"
            >
              <div className="hm-case-info">
                <p className="hm-case-tag">{c.tag}</p>
                <h3>
                  {c.title.map((l) => (
                    <span key={l}>{l}</span>
                  ))}
                </h3>
                <button type="button" className="hm-case-btn" onClick={(e) => open(i, e)}>
                  <span>View case</span>
                  <i>→</i>
                </button>
              </div>
              <div className="hm-case-img">
                <CaseArt kind={c.art} />
              </div>
            </article>
          ))}
        </motion.div>
        <div className="hm-wk-progress">
          <motion.i style={{ scaleX: motionOn ? bar : 0 }} />
        </div>
      </div>
      <CaseModal
        c={openCase === null ? null : WORK.cases[openCase]}
        origin={origin}
        onClose={() => setOpenCase(null)}
        onNext={() => setOpenCase((openCase + 1) % WORK.cases.length)}
      />
    </section>
  );
}

function CaseModal({ c, origin, onClose, onNext }) {
  const last = useRef(c);
  if (c) last.current = c;
  const shown = last.current;
  useEffect(() => {
    if (!c) return undefined;
    const key = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [c, onClose]);
  if (!shown) return null;
  return (
    <div
      className={`hm-modal${c ? " on" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={shown.title.join(" ")}
      aria-hidden={!c}
    >
      <div className="hm-md-bg" onClick={onClose} />
      <div
        className="hm-md-in"
        style={{
          "--c": shown.bg,
          "--t": shown.fg,
          "--ox": `${origin[0]}%`,
          "--oy": `${origin[1]}%`,
        }}
      >
        <button
          type="button"
          className="hm-md-x"
          aria-label="Close"
          onClick={onClose}
          tabIndex={c ? 0 : -1}
        >
          ×
        </button>
        <div className="hm-md-img">
          <CaseArt kind={shown.art} />
        </div>
        <div className="hm-md-txt">
          <p className="hm-case-tag">{shown.tag}</p>
          <h3 className="hm-md-title">{shown.title.join(" ")}</h3>
          <p className="hm-md-body">{shown.body}</p>
          <div className="hm-md-stats">
            {shown.stats.map(([big, small]) => (
              <div key={small}>
                <b>{big}</b>
                <span>{small}</span>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="hm-btn-y hm-md-next"
            onClick={onNext}
            tabIndex={c ? 0 : -1}
          >
            <span>Next case</span>
            <Arrow w={28} h={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** The small label next to the sculpture: when the step changes its letters scramble, then settle. */
function useScramble(text, on) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (!on) {
      setShown(text);
      return undefined;
    }
    const glyphs = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const start = performance.now();
    let raf;
    const tick = (now) => {
      const k = Math.min(1, (now - start) / 700);
      let out = "";
      for (let i = 0; i < text.length; i += 1)
        out +=
          k * 1.6 - (i / text.length) * 0.6 >= 1
            ? text[i]
            : glyphs[(Math.random() * glyphs.length) | 0];
      setShown(out);
      if (k < 1) raf = requestAnimationFrame(tick);
      else setShown(text);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, on]);
  return shown;
}

/* 05 process -------------------------------------------------------------------------------- */
export function Process({ motionOn }) {
  const ref = useRef(null);
  const [step, setStep] = useState(0);
  const { scrollYProgress: pin } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const { scrollYProgress: pass } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const modeFor = (s) => ["sketch", "clay", "color"][s];
  const label = useScramble(PROCESS.steps[step].name, motionOn);

  useMotionValueEvent(
    pin,
    "change",
    (v) => motionOn && setStep(Math.min(2, Math.max(0, Math.floor(v * 3)))),
  );
  const inside = useRef(false);
  const emit = (mode, instant = false) =>
    window.dispatchEvent(new CustomEvent("hm-mode", { detail: { mode, instant } }));
  useMotionValueEvent(pass, "change", (v) => {
    const now = v > 0.02 && v < 0.98;
    if (now !== inside.current) {
      inside.current = now;
      emit(now ? modeFor(step) : "color", true); // coming in or leaving: no sweep, just the look
    }
  });
  useEffect(() => {
    if (inside.current) emit(modeFor(step));
  }, [step]);

  const go = (i) => {
    if (!motionOn) return setStep(i);
    const box = ref.current;
    window.scrollTo({
      top: box.offsetTop + ((i + 0.5) / 3) * (box.offsetHeight - window.innerHeight),
      behavior: "smooth",
    });
  };

  return (
    <section
      className={`hm-ch hm-process${motionOn ? " is-tall" : ""}`}
      id="process"
      data-bg="navy"
      ref={ref}
    >
      <div className="hm-stick">
        <div className="hm-pr-head">
          <Kicker n="05">{PROCESS.kicker}</Kicker>
          <h2 className="hm-pr-title">
            {PROCESS.title.map((l) => (
              <span key={l} className="hm-pr-l">
                {l}
              </span>
            ))}
          </h2>
        </div>
        <ol className="hm-pr-steps">
          {PROCESS.steps.map((s, i) => (
            <li key={s.n} className={i === step ? "on" : ""}>
              <span className="hm-pr-n">
                <b>{s.n}</b>
              </span>
              <h3>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === step ? "step" : undefined}
                >
                  {s.name}
                </button>
              </h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
        <div className="hm-pr-scan" aria-hidden="true">
          <span>{label}</span>
        </div>
      </div>
    </section>
  );
}

/* 06 clients -------------------------------------------------------------------------------- */
function Count({ to, plus, play }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!play) return undefined;
    let raf;
    const start = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - start) / 1400);
      setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [play, to]);
  return (
    <>
      <b>{n}</b>
      {plus && <span>+</span>}
    </>
  );
}

const SHAPE_CYCLE = ["c", "t", "h", "s"];

export function Clients({ motionOn }) {
  const ref = useRef(null);
  const view = useRef(null);
  const [seen, setSeen] = useState(!motionOn);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const left = useTransform(scrollYProgress, [0, 1], ["0%", "-22%"]);
  const right = useTransform(scrollYProgress, [0, 1], ["-22%", "0%"]);

  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), {
      threshold: 0.3,
    });
    observer.observe(view.current);
    return () => observer.disconnect();
  }, []);

  const rowOne = Array.from({ length: 3 }, () => MARQUEE.solid).flat();
  return (
    <section className="hm-ch hm-clients" id="clients" data-bg="blue" ref={ref}>
      <div className="hm-marquee" aria-hidden="true">
        <div className="hm-mq-row">
          <motion.div className="hm-mq-in" style={motionOn ? { x: left } : undefined}>
            {rowOne.map((w, i) => (
              <span key={i}>
                {w} <i className={`hm-sh sh-${SHAPE_CYCLE[i % 4]}`} />{" "}
              </span>
            ))}
          </motion.div>
        </div>
        <div className="hm-mq-row out">
          <motion.div className="hm-mq-in" style={motionOn ? { x: right } : undefined}>
            {Array.from({ length: 4 }, (_, i) => (
              <span key={i}>
                {MARQUEE.hollow} <i className={`hm-sh sh-${SHAPE_CYCLE[(i + 2) % 4]}`} />{" "}
              </span>
            ))}
          </motion.div>
        </div>
      </div>

      <div className="hm-cl-wrap" ref={view}>
        <div className="hm-cl-intro">
          <Kicker n="06">{CLIENTS.kicker}</Kicker>
          <h2 className="hm-big-title">{CLIENTS.title}</h2>
          <p className="hm-cl-copy">{CLIENTS.copy}</p>
          <div className="hm-stats">
            {CLIENTS.stats.map((s) => (
              <div key={s.label}>
                <Count to={s.count} plus={s.plus} play={seen} />
                <p>{s.label}</p>
              </div>
            ))}
          </div>
        </div>
        <ul className="hm-cl-grid">
          {CLIENTS.tiles.map((t) => (
            <li key={t.name} className="hm-cl-cell" data-cursor="big">
              <LineIcon kind={t.icon} />
              <span>{t.name}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="hm-awards">
        <Kicker n="06.1">{RECOGNITION.kicker}</Kicker>
        <ul className={`hm-aw-list${seen ? " in" : ""}`}>
          {RECOGNITION.rows.map((r) => (
            <li key={r.name}>
              <span className="hm-aw-y">{r.year}</span>
              <span className="hm-aw-n">{r.name}</span>
              <span className="hm-aw-p">{r.project}</span>
              <i className={`hm-aw-sh sh-${r.shape}`} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* 07 contact -------------------------------------------------------------------------------- */
export function Contact({ onToast }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState("join");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");

  function submit(e) {
    e.preventDefault();
    if (mode === "join") {
      const value = code.trim();
      if (!value) return setMsg("Paste your invite code first.");
      navigate(`/join/${encodeURIComponent(value)}`);
    } else navigate(mode === "create" ? "/register" : "/login");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      onToast("Address copied");
    } catch {
      onToast("Could not copy");
    }
  }
  const current = CONTACT.modes.find((m) => m.id === mode);

  return (
    <section className="hm-ch hm-contact" id="contact" data-bg="yellow">
      <div className="hm-ct-in">
        <Kicker n="07">{CONTACT.kicker}</Kicker>
        <h2 className="hm-ct-title" aria-label={CONTACT.title.join(" ")}>
          {CONTACT.title.map((l) => (
            <span key={l} className="ln" aria-hidden="true">
              {l}
            </span>
          ))}
        </h2>
        <div className="hm-ct-slot" aria-hidden="true" />
        <div className="hm-ct-row">
          <form className="hm-ct-form" onSubmit={submit} noValidate>
            <fieldset className="full">
              <legend>I want to</legend>
              <div className="hm-chips">
                {CONTACT.modes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`hm-chip${m.id === mode ? " on" : ""}`}
                    aria-pressed={m.id === mode}
                    onClick={() => setMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </fieldset>
            {mode === "join" && (
              <label className="full">
                <span>Room code</span>
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Paste your invite code"
                  autoComplete="off"
                />
              </label>
            )}
            <button className="hm-btn-n" type="submit">
              <span>{current.action}</span>
              <Arrow w={34} h={16} />
            </button>
            <p className="hm-ct-msg" role="status">
              {msg}
            </p>
          </form>
          <div className="hm-ct-side">
            <p className="hm-ct-note">
              {CONTACT.note[0]}
              <br />
              {CONTACT.note[1]}
            </p>
            <div className="hm-ct-lines">
              {CONTACT.lines.map(([k, v]) => (
                <p key={k}>
                  <small>{k}</small>
                  {v}
                </p>
              ))}
              <p>
                <small>Share</small>
                <button type="button" className="hm-copy" onClick={copy}>
                  {CONTACT.copy}
                </button>
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* footer ------------------------------------------------------------------------------------ */
// The wordmark: one coloured tile per letter (round, arch or square), navy letters on top.
const LETTERS = [
  ["B", "white", "round"],
  ["O", "yellow", "round"],
  ["A", "pink", "arch"],
  ["R", "blue", "square"],
  ["D", "coral", "round"],
  ["L", "white", "square"],
  ["Y", "yellow", "arch"],
];

export function Footer() {
  return (
    <footer className="hm-foot">
      <div className="hm-ft-mark" role="img" aria-label="Boardly">
        {LETTERS.map(([ch, color, shape], i) => (
          <span
            key={i}
            className={`hm-letter hm-letter--${shape} hm-c--${color}`}
            aria-hidden="true"
          >
            {ch}
          </span>
        ))}
      </div>
      <div className="hm-ft-row">
        <nav aria-label="Footer">
          {FOOTER.links.map((l) => (
            <a key={l.href} href={l.href}>
              {l.label}
            </a>
          ))}
        </nav>
        <p>{FOOTER.copyright}</p>
        <a className="hm-to-top" href="#hero" aria-label="Back to the top">
          ↑
        </a>
      </div>
    </footer>
  );
}
