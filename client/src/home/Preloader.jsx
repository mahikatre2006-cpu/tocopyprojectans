// The opening screen: four little shapes bob above a big percentage counter on the blue page, then
// coloured bars sweep up and reveal the home page. Inspired by the OBLO studio site.
//
// It is used twice, so the counter never jumps:
//   <Preloader />            as the "page is loading" screen (while the home page's code downloads):
//                            the number creeps up towards 90 %
//   <Preloader finishing />  inside the home page: counts on to 100 %, sweeps away, then calls onDone
// The number is kept in `shared.pct` so the second one carries on where the first stopped.
import { useEffect, useRef, useState } from "react";
import "./preloader.css";

export const PRE_KEY = "boardly-preloader-seen";
const shared = { pct: 0 };

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export function preloaderWanted() {
  try {
    return !reduced() && sessionStorage.getItem(PRE_KEY) !== "1";
  } catch {
    return false; // storage blocked: skip it rather than show it on every visit
  }
}

export default function Preloader({ finishing = false, onReveal, onDone }) {
  const [pct, setPct] = useState(shared.pct);
  const [phase, setPhase] = useState("count"); // count -> cover -> reveal
  const done = useRef(onDone);
  done.current = onDone;
  const reveal = useRef(onReveal);
  reveal.current = onReveal;

  // The counter.
  useEffect(() => {
    let frame;
    const start = performance.now();
    const from = shared.pct;
    const tick = (now) => {
      const t = now - start;
      // loading: ease towards 90 %; finishing: run on to 100 % in 0.8 s
      const value = finishing
        ? from + (100 - from) * Math.min(1, t / 800)
        : 90 * (1 - Math.exp(-t / 1400));
      shared.pct = Math.max(shared.pct, value);
      setPct(Math.round(shared.pct));
      if (finishing && t >= 800) {
        setPhase("cover");
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [finishing]);

  // The sweep: bars rise over the screen (cover), then continue up and away (reveal).
  useEffect(() => {
    if (phase === "cover") {
      const t = setTimeout(() => setPhase("reveal"), 750);
      return () => clearTimeout(t);
    }
    if (phase === "reveal") {
      reveal.current?.();
      const t = setTimeout(() => done.current?.(), 850);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [phase]);

  return (
    <div className={`pre pre--${phase}`} role="status" aria-label="Loading Boardly">
      <div className="pre__centre" aria-hidden="true">
        <div className="pre__shapes">
          <i className="pre__dot" />
          <i className="pre__half" />
          <i className="pre__tri" />
          <i className="pre__sq" />
        </div>
        <p className="pre__count">
          {pct}
          <sup>%</sup>
        </p>
      </div>
      <p className="pre__caption" aria-hidden="true">
        Shaping something tangible
      </p>
      <div className="pre__steps" aria-hidden="true">
        {["#FC6A4B", "#F8E852", "#F25AA8", "#0F379E", "#F5EEE4"].map((c, i) => (
          <span key={c} style={{ background: c, "--i": i }} />
        ))}
      </div>
    </div>
  );
}
