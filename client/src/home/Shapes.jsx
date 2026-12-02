// Small flat-clay SVG drawings: the feature icons, the "built for" tile icons, the award shapes and the
// pictures on the case cards. Plain shapes with a soft highlight, all drawn for Boardly.
import { COLORS } from "./content.js";

const NAVY = COLORS.navy;

/** The four feature icons (clay look: a flat colour plus a lighter highlight). */
export function ClayIcon({ kind }) {
  const common = { viewBox: "0 0 120 120", "aria-hidden": true, className: "hm-clay" };
  if (kind === "arch") {
    return (
      <svg {...common}>
        <path d="M24 100V56a36 36 0 0 1 72 0v44H72V56a12 12 0 0 0-24 0v44z" fill="#d94a30" />
        <path
          d="M24 100V56a36 36 0 0 1 20-32"
          fill="none"
          stroke="#ff9a85"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === "sphere") {
    return (
      <svg {...common}>
        <defs>
          <radialGradient id="hm-sph" cx="35%" cy="30%" r="75%">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#cfcfd8" />
          </radialGradient>
        </defs>
        <circle cx="60" cy="60" r="38" fill="url(#hm-sph)" />
      </svg>
    );
  }
  if (kind === "torus") {
    return (
      <svg {...common}>
        <circle cx="60" cy="60" r="30" fill="none" stroke="#f1eee8" strokeWidth="20" />
        <path
          d="M34 48a30 30 0 0 1 36-20"
          fill="none"
          stroke="#ffffff"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M22 100V74h22V52h22V30h30v70z" fill={NAVY} />
      <path
        d="M22 74h22V52h22V30"
        fill="none"
        stroke="#3b4fc0"
        strokeWidth="5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Line icons for the "built for" tiles; they use the colour of the text around them. */
export function LineIcon({ kind }) {
  const p = {
    viewBox: "0 0 64 64",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.6",
    "aria-hidden": true,
    className: "hm-line",
  };
  if (kind === "wave") {
    return (
      <svg {...p}>
        <circle cx="32" cy="32" r="22" />
        <path d="M14 34q9-10 18 0t18 0" />
      </svg>
    );
  }
  if (kind === "diamond") {
    return (
      <svg {...p}>
        <path d="M32 8l22 24-22 24L10 32z" />
        <path d="M10 32h44M32 8v48" />
      </svg>
    );
  }
  if (kind === "arch") {
    return (
      <svg {...p}>
        <path d="M14 54V30a18 18 0 0 1 36 0v24M26 54V32a6 6 0 0 1 12 0v22" />
      </svg>
    );
  }
  if (kind === "hexagon") {
    return (
      <svg {...p}>
        <path d="M32 8l20 12v24L32 56 12 44V20z" />
        <path d="M32 22l10 6v12l-10 6-10-6V28z" />
      </svg>
    );
  }
  if (kind === "star") {
    return (
      <svg {...p}>
        <path d="M32 6c2 14 6 24 26 26-20 2-24 12-26 26-2-14-6-24-26-26 20-2 24-12 26-26z" />
      </svg>
    );
  }
  return (
    <svg {...p}>
      {[16, 28, 40].map((x) =>
        [16, 28, 40].map((y) => (
          <circle key={x + "-" + y} cx={x + 4} cy={y + 4} r={(x + y) % 5 === 0 ? 3 : 1.6} />
        )),
      )}
    </svg>
  );
}

/** The little filled shape at the end of an award row. */
export function AwardShape({ kind }) {
  const p = { viewBox: "0 0 24 24", "aria-hidden": true, className: "hm-award-shape" };
  if (kind === "circle")
    return (
      <svg {...p}>
        <circle cx="12" cy="12" r="9" fill="currentColor" />
      </svg>
    );
  if (kind === "triangle")
    return (
      <svg {...p}>
        <path d="M12 3l10 18H2z" fill="currentColor" />
      </svg>
    );
  if (kind === "half")
    return (
      <svg {...p}>
        <path d="M3 18a9 9 0 0 1 18 0z" fill="currentColor" />
      </svg>
    );
  return (
    <svg {...p}>
      <rect x="3" y="3" width="18" height="18" fill="currentColor" />
    </svg>
  );
}

/** The picture on each case card: a tiny whiteboard in the card's own style. */
export function CaseArt({ kind }) {
  const frame = {
    viewBox: "0 0 400 300",
    preserveAspectRatio: "xMidYMid slice",
    "aria-hidden": true,
    className: "hm-art",
  };
  if (kind === "notes") {
    return (
      <svg {...frame}>
        <rect width="400" height="300" fill="#ffd9a8" />
        <circle cx="300" cy="90" r="120" fill="#fcb94a" opacity=".55" />
        <rect x="40" y="46" width="320" height="208" rx="18" fill="#fff" />
        <g transform="rotate(-5 110 120)">
          <rect x="62" y="74" width="92" height="84" rx="6" fill="#ffccd0" />
          <rect x="76" y="92" width="62" height="8" rx="4" fill={NAVY} />
          <rect x="76" y="110" width="44" height="8" rx="4" fill={NAVY} />
        </g>
        <g transform="rotate(4 220 120)">
          <rect x="176" y="70" width="92" height="84" rx="6" fill="#9cc3ff" />
          <rect x="190" y="88" width="62" height="8" rx="4" fill={NAVY} />
          <rect x="190" y="106" width="40" height="8" rx="4" fill={NAVY} />
        </g>
        <rect
          x="290"
          y="96"
          width="50"
          height="50"
          rx="6"
          fill="#a7eb98"
          transform="rotate(-3 315 120)"
        />
        <path
          d="M84 206q60-40 120 0t110-10"
          fill="none"
          stroke={COLORS.blue}
          strokeWidth="9"
          strokeLinecap="round"
        />
        <path
          d="M250 170v40l12-11 10 22 10-5-10-21 16-2z"
          fill={COLORS.coral}
          stroke="#fff"
          strokeWidth="3"
        />
      </svg>
    );
  }
  if (kind === "shapes") {
    return (
      <svg {...frame}>
        <rect width="400" height="300" fill="#f7d6ff" />
        <rect x="40" y="46" width="320" height="208" rx="18" fill="#fff" />
        <circle cx="120" cy="120" r="42" fill="none" stroke={COLORS.coral} strokeWidth="10" />
        <path
          d="M190 164l44-84 44 84z"
          fill="none"
          stroke={COLORS.blue}
          strokeWidth="10"
          strokeLinejoin="round"
        />
        <rect
          x="298"
          y="86"
          width="52"
          height="76"
          rx="6"
          fill="none"
          stroke="#e65bc9"
          strokeWidth="10"
        />
        <path
          d="M70 214q40-26 80 0t80 0 80 0"
          fill="none"
          stroke="#00b351"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <g transform="rotate(35 330 70)">
          <rect x="318" y="20" width="18" height="90" rx="3" fill={COLORS.yellow} />
          <path d="M318 110h18l-9 20z" fill="#ffccd0" />
        </g>
      </svg>
    );
  }
  if (kind === "board") {
    return (
      <svg {...frame}>
        <rect width="400" height="300" fill="#bcd0ff" />
        {[40, 148, 256].map((x, i) => (
          <g key={x}>
            <rect x={x} y="40" width="104" height="220" rx="12" fill="#fff" opacity=".85" />
            <rect x={x + 12} y="54" width="44" height="10" rx="5" fill={NAVY} />
            {Array.from({ length: i === 2 ? 1 : 2 }, (_, r) => (
              <g key={r}>
                <rect
                  x={x + 12}
                  y={80 + r * 62}
                  width="80"
                  height="48"
                  rx="8"
                  fill={["#ffccd0", "#fce93a", "#a7eb98"][(i + r) % 3]}
                />
                <rect x={x + 22} y={92 + r * 62} width="48" height="7" rx="3.5" fill={NAVY} />
              </g>
            ))}
          </g>
        ))}
        <circle cx="338" cy="200" r="18" fill="#00b351" />
        <path
          d="M329 200l6 6 11-13"
          fill="none"
          stroke="#fff"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg {...frame}>
      <rect width="400" height="300" fill="#ffe27a" />
      <rect x="40" y="46" width="320" height="208" rx="18" fill="#fff" />
      <circle cx="318" cy="96" r="30" fill={COLORS.coral} />
      <rect x="66" y="72" width="110" height="12" rx="6" fill={NAVY} />
      <rect x="66" y="94" width="70" height="8" rx="4" fill="#b8b8c4" />
      {[
        [80, 60, COLORS.blue],
        [140, 100, COLORS.coral],
        [200, 50, COLORS.yellow],
        [260, 120, "#e65bc9"],
      ].map(([x, h, c]) => (
        <rect key={x} x={x} y={230 - h} width="44" height={h} rx="10" fill={c} />
      ))}
      <circle cx="240" cy="130" r="16" fill={COLORS.coral} opacity=".3" />
      <circle cx="240" cy="130" r="6" fill={COLORS.coral} stroke="#fff" strokeWidth="3" />
    </svg>
  );
}

/** Two little people made of arches: the Boardly mark. */
export function Mark({ className = "" }) {
  return (
    <svg className={className} viewBox="0 0 64 40" aria-hidden="true">
      <circle cx="14" cy="6" r="5" fill="currentColor" />
      <path d="M4 36V22a10 10 0 0 1 20 0v14z" fill="currentColor" />
      <circle cx="46" cy="8" r="5" fill="#F1684E" />
      <path d="M36 36V24a10 10 0 0 1 20 0v12z" fill="#F1684E" />
    </svg>
  );
}
