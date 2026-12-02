// The 3D story behind the home page: ONE fixed WebGL canvas. The clay sculpture on its round pedestal
// sits beside the hero text, bursts apart while the manifesto scrolls, lands in the four feature
// cards, floats away, comes back on the pedestal for the process (sketch -> clay -> colour), and
// finishes beside the contact form.
//
// Sizes, poses, colours, camera and light values follow the measurements taken from the OBLO template
// (design grid 2048 x 1152). The code is ours. Nothing here touches the DOM except `canvas` and the
// elements it measures (sections and feature-card slots).
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";

/* ---------- the measurements ---------- */
const DIM = {
  plinth: { R: 2.975, H: 0.638 },
  arch: { R: 1.22, r: 0.535, L: 1.887, D: 0.95 },
  ball: { r: 0.54 },
  half: { R: 1.827, D: 0.36 },
  stairs: { hs: [0.63, 0.437, 0.377, 0.416], runs: [0.35, 0.28, 0.344, 0.476], D: 1, ext: 1.25 },
  quarter: { R: 1.0697, Ry: 1.26, D: 1.1425 },
  cone: { r: 0.43, h: 0.913 },
  torus: { R: 0.575, t: 0.222 },
};

// Where every piece rests in the hero (position, rotation).
const REST = {
  plinth: { p: [0, 0, 0], r: [0, 0, 0] },
  arch: { p: [-0.708, 0, -0.934], r: [0, 0.581, 0] },
  ball: { p: [-0.708, 3.627, -0.934], r: [0.2, 0.5, 0] },
  half: { p: [0.503, 1.827, -1.5], r: [0, -0.92, 0] },
  stairs: { p: [0.321, 0, -0.077], r: [0, -0.75, 0] },
  quarter: { p: [-1.432, 0, -0.182], r: [0, 0.597, 0] },
  cone: { p: [-0.3, 0, 1.304], r: [0, 0, 0] },
  torus: { p: [1.786, 0.721, 0.897], r: [-1.053, -0.124, -0.803], order: "YZX" },
  dot: { p: [-1.243, 0.2, 2.063], r: [0, 0, 0] },
  fCoral: { p: [-2.385, 2.05, 0.6], r: [0, 0, 0] },
  fNavy: { p: [2.493, 3.025, -1.2], r: [0, 0, 0] },
  fWhite: { p: [3.034, 1.064, 0.2], r: [0, 0, 0] },
  fPyr: { p: [2.669, 1.814, -0.352], r: [-0.032, -0.201, -0.088] },
};
// Where they fly to when the manifesto bursts them apart.
const BURST = {
  plinth: { p: [0, -9, -2], r: [0.5, 0.8, 0], s: 0.8 },
  arch: { p: [-6.4, 3.3, -1.5], r: [0.35, 0.9, 0.25] },
  ball: { p: [6.3, 4.1, -0.5], r: [0, 0, 0], s: 1.15 },
  half: { p: [6.6, -1.9, -1.8], r: [0.4, -0.6, -0.5] },
  stairs: { p: [-7.6, -2.7, -1.2], r: [0.2, 0.9, 0.2], s: 0.9 },
  quarter: { p: [-3.6, -4.3, 0.5], r: [-0.3, 0.6, 0.4], s: 0.9 },
  cone: { p: [3.9, -4.1, 1.5], r: [0.5, 0, -0.6] },
  torus: { p: [1.9, 5.8, -1.4], r: [1.1, 0.2, 0.3], s: 1.1 },
  dot: { p: [-2.4, 5.6, 0.5], r: [0, 0, 0], s: 1.2 },
  fCoral: { p: [-8.8, 0.8, -3], r: [0, 0, 0], s: 1.3 },
  fNavy: { p: [9.4, 1.6, -4], r: [0, 0, 0], s: 1.4 },
  fWhite: { p: [0.2, -5.3, 1.8], r: [0, 0, 0], s: 1.5 },
  fPyr: { p: [-4.6, 5.7, -2.5], r: [0.4, 0.7, 0.2], s: 1.3 },
};
// The four pieces that land in the feature cards, and how large they appear there (card slot order).
const CARD_PIECES = ["arch", "ball", "torus", "stairs"];
const CARD_SIZE = { arch: 3.7, ball: 1.04, torus: 1.5, stairs: 2.2 };
const AWAY = {
  half: [-13, 7, -3],
  quarter: [-12, -6, -2],
  cone: [12, -7, -2],
  dot: [-4, 9, -1],
  plinth: [0, -12, -4],
  fCoral: [-14, 1, -4],
  fNavy: [14, 5, -5],
  fWhite: [13, -2, -3],
  fPyr: [3, 10, -1],
};
// The order pieces leave in (so they do not all move at once) and the stage list.
const ORDER = [
  "arch",
  "fCoral",
  "ball",
  "torus",
  "fPyr",
  "half",
  "fNavy",
  "cone",
  "quarter",
  "fWhite",
  "stairs",
  "dot",
];
// While the manifesto is read the whole ring of pieces turns round the text (anticlockwise, in the plane
// of the screen, along an ellipse as wide as the page). RING_TURN is the angle reached at the end of the
// reading; the pieces turn a little about themselves too (whole turns only, so each one is back in its
// exact pose when it lands in the feature cards). [axis x, y, z, turns] per piece.
const RING_TURN = 1.7;
const RING_FIT = 0.82; // no piece may sit further out than this share of the visible half-width/height
const TUMBLE = {
  arch: [0.3, 1, 0.2, 1],
  ball: [1, 0.4, 0, 1],
  half: [0.2, 0.3, 1, -1],
  stairs: [0.1, 1, 0.3, -1],
  quarter: [0.5, 0.2, 1, 1],
  cone: [1, 0.2, 0.4, -1],
  torus: [1, 0.2, 0.5, 1],
  dot: [0, 1, 0.2, 1],
  fCoral: [0.4, 1, 0.3, -1],
  fNavy: [1, 0.3, 0.2, 1],
  fWhite: [0.2, 1, 0.5, -1],
  fPyr: [0.3, 0.6, 1, 1],
};
const TUMBLE_AXIS = new THREE.Vector3();
const RING_A = new THREE.Vector3();
const RING_B = new THREE.Vector3();
/**
 * Turn a position round the middle of the page along the ellipse that fits the screen (a rigid turn of
 * the ring). `ring` = the centre and half-size of what the camera sees; pieces are pulled in so that
 * none leaves the screen at the top, bottom or sides.
 */
function turnRing(v, angle, out, ring) {
  let u = (v.x - ring.cx) / ring.rx;
  let w = (v.y - ring.cy) / ring.ry;
  const len = Math.hypot(u, w);
  if (len > RING_FIT) {
    u *= RING_FIT / len;
    w *= RING_FIT / len;
  }
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  return out.set(ring.cx + (u * c - w * sn) * ring.rx, ring.cy + (u * sn + w * c) * ring.ry, v.z);
}
// Two sets of models. "boardly" (default): pieces that belong to a whiteboard and to the feature cards
// (pencil = Draw, sticky note = Notes, cursor = Share, shield = Safe; a speech bubble, an eraser and a
// marker besides). "classic": the original abstract clay shapes. Try the old one with /?shapes=classic,
// or make it the default by changing DEFAULT_SHAPES.
const DEFAULT_SHAPES = "boardly";
const BOARDLY = {
  arch: { geom: "pencil" },
  ball: {
    geom: "note",
    scale: 1,
    mat: () => clay("#FFE95C", { rough: 0.5, glow: 0.14, glowCol: "#FFF27A" }),
  },
  half: { geom: "bubble", mat: () => clay("#8A2B90", { rough: 0.48, coat: 0.3, glow: 0.08 }) },
  stairs: { geom: "shield" },
  quarter: { geom: "eraser" },
  cone: { geom: "marker" },
  torus: {
    geom: "cursor",
    mat: () => clay("#F5F2F2", { rough: 0.45, spec: 0.5, glow: 0.25, glowCol: "#FFCDB6" }),
    rest: { r: [-0.12, -0.45, -0.1], order: "XYZ" },
  },
};
const BOARDLY_CARD_SIZE = { arch: 3.3, ball: 1.2, torus: 1.6, stairs: 2.1 };
const BURST_SIZE = 1.3; // how big every piece looks while the manifesto is read (its box diagonal, world units)
const STAGES = ["hero", "burst", "services", "up", "process", "gone", "contact"];
// For each step between two stages: which section's scroll window drives it.
const STEPS = [
  { to: "burst", sec: "manifesto", a: -0.85, b: 0.55, stagger: 0.35 },
  { to: "services", sec: "services", a: -0.95, b: 0.12, stagger: 0.3 },
  { to: "up", sec: "work", a: -0.9, b: 0.05, stagger: 0.2 },
  { to: "process", sec: "process", a: -0.95, b: 0.15, stagger: 0.35 },
  { to: "gone", sec: "clients", a: -1, b: -0.1, stagger: 0.15 },
  { to: "contact", sec: "contact", a: -0.9, b: 0.1, stagger: 0.3 },
];
// Page colours behind the 3D (the cream, blue-again and footer blocks cover the canvas with their own).
const SECTION_IDS = ["hero", "manifesto", "services", "work", "process", "clients", "contact"];

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

/* ---------- shapes ---------- */
function extrude(shape, depth, bevel, segments = 24, bevelSegments = 4) {
  const d = depth - 2 * bevel;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments: segments,
  });
  g.translate(0, 0, -d / 2);
  return g;
}

/** The whiteboard models. `coarse` = few facets, used for the white "sketch" lines. */
function buildBoardly(coarse) {
  const seg = coarse ? 6 : 24;
  const bs = coarse ? 1 : 4;
  const g = {};
  // pencil: a six-sided body with a sharpened point, standing on its end
  const body = new THREE.CylinderGeometry(0.62, 0.62, 2.2, 6, 1).translate(0, 1.1, 0);
  const tip = new THREE.ConeGeometry(0.62, 1, 6, 1).translate(0, 2.7, 0);
  g.pencil = mergeSimple([body, tip]);
  // sticky note: a square with one corner folded off
  const note = new THREE.Shape();
  note.moveTo(-0.55, -0.55);
  note.lineTo(0.25, -0.55);
  note.lineTo(0.55, -0.25);
  note.lineTo(0.55, 0.55);
  note.lineTo(-0.55, 0.55);
  note.closePath();
  g.note = extrude(note, 0.16, 0.03, seg, bs);
  // speech bubble with a tail at the bottom left
  const b = new THREE.Shape();
  b.moveTo(-0.85, -0.95);
  b.lineTo(-1.0, -1.65);
  b.lineTo(-0.2, -0.95);
  b.lineTo(0.85, -0.95);
  b.quadraticCurveTo(1.4, -0.95, 1.4, -0.4);
  b.lineTo(1.4, 0.4);
  b.quadraticCurveTo(1.4, 0.95, 0.85, 0.95);
  b.lineTo(-0.85, 0.95);
  b.quadraticCurveTo(-1.4, 0.95, -1.4, 0.4);
  b.lineTo(-1.4, -0.4);
  b.quadraticCurveTo(-1.4, -0.95, -0.85, -0.95);
  b.closePath();
  g.bubble = extrude(b, 0.4, 0.05, seg, bs).translate(0.95, 0.55, 0);
  // shield (for "Safe")
  const sh = new THREE.Shape();
  sh.moveTo(0, 1.7);
  sh.quadraticCurveTo(0.5, 1.75, 0.75, 1.95);
  sh.quadraticCurveTo(1.0, 1.75, 1.5, 1.7);
  sh.lineTo(1.5, 0.95);
  sh.quadraticCurveTo(1.45, 0.3, 0.75, 0);
  sh.quadraticCurveTo(0.05, 0.3, 0, 0.95);
  sh.closePath();
  g.shield = extrude(sh, 0.55, 0.07, seg, bs);
  // eraser: a soft block
  const er = new THREE.Shape();
  er.moveTo(-1.5, 0.1);
  er.lineTo(-0.1, 0.1);
  er.lineTo(-0.1, 0.8);
  er.lineTo(-1.5, 0.8);
  er.closePath();
  g.eraser = extrude(er, 0.9, 0.12, seg, bs).translate(0, -0.1, 0);
  // marker: a barrel with a narrow tip, standing on its end
  const barrel = new THREE.CylinderGeometry(0.3, 0.3, 0.8, coarse ? 8 : 32, 1).translate(0, 0.4, 0);
  const nib = new THREE.CylinderGeometry(0.1, 0.3, 0.45, coarse ? 8 : 32, 1).translate(0, 1.025, 0);
  g.marker = mergeSimple([barrel, nib]);
  // mouse pointer (for "Share": live cursors)
  const k = 0.075;
  const cur = new THREE.Shape();
  [
    [0, 0],
    [0, 17],
    [4, 13],
    [7, 20],
    [10, 19],
    [7, 12],
    [12, 12],
  ].forEach(([x, y], i) => {
    if (i === 0) cur.moveTo(x * k, -y * k);
    else cur.lineTo(x * k, -y * k);
  });
  cur.closePath();
  g.cursor = extrude(cur, 0.2, 0.03, seg, bs).translate(-0.45, 0.75, 0);
  return g;
}

function buildGeometries() {
  const g = {};
  const p = DIM.plinth;
  g.plinth = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, -p.H),
      new THREE.Vector2(p.R, -p.H),
      new THREE.Vector2(p.R, -0.03),
      new THREE.Vector2(p.R - 0.03, 0),
      new THREE.Vector2(0, 0),
    ],
    128,
  );

  const a = DIM.arch;
  const arch = new THREE.Shape();
  arch.moveTo(-a.R, 0);
  arch.lineTo(-a.R, a.L);
  arch.absarc(0, a.L, a.R, Math.PI, 0, true);
  arch.lineTo(a.R, 0);
  arch.lineTo(a.r, 0);
  arch.lineTo(a.r, a.L);
  arch.absellipse(0, a.L, a.r, a.r - 0.07, 0, Math.PI, false);
  arch.lineTo(-a.r, 0);
  arch.closePath();
  g.arch = extrude(arch, a.D, 0.036, 64);

  const h = DIM.half;
  const half = new THREE.Shape();
  for (let i = 0; i <= 96; i += 1) {
    const t = -Math.PI / 2 + (Math.PI * i) / 96;
    const x = 1.07 * Math.cos(t) * h.R;
    const y = 0.1 * h.R + 0.9 * Math.sin(t) * h.R;
    if (i === 0) half.moveTo(x, y);
    else half.lineTo(x, y);
  }
  half.closePath();
  g.half = extrude(half, h.D, 0.03, 12);

  const q = DIM.quarter;
  const quarter = new THREE.Shape();
  quarter.moveTo(0, 0);
  for (let i = 0; i <= 80; i += 1) {
    const t = (i / 80) * (Math.PI / 2);
    quarter.lineTo(-q.R * Math.sin(t), q.Ry * Math.cos(t));
  }
  quarter.closePath();
  g.quarter = extrude(quarter, q.D, 0.02, 12);

  const s = DIM.stairs;
  const run = s.runs.reduce((x, y) => x + y, 0);
  const steps = new THREE.Shape();
  steps.moveTo(0, 0);
  steps.lineTo(run, 0);
  let x = run;
  let y = 0;
  for (let i = 0; i < s.hs.length; i += 1) {
    y += s.hs[i];
    steps.lineTo(x, y);
    x -= s.runs[i];
    steps.lineTo(x, y);
  }
  steps.closePath();
  const main = extrude(steps, s.D, 0.026, 4);
  const wall = new THREE.Shape();
  wall.moveTo(run - s.runs[0], 0);
  wall.lineTo(run + 0.003, 0);
  wall.lineTo(run + 0.003, s.hs[0] - 0.002);
  wall.lineTo(run - s.runs[0], s.hs[0] - 0.002);
  wall.closePath();
  const ext = extrude(wall, s.ext + 0.2, 0.02, 4);
  ext.translate(0, 0, -s.D / 2 - s.ext / 2 + 0.1);
  g.stairs = mergeSimple([main, ext]);

  g.cone = new THREE.ConeGeometry(DIM.cone.r, DIM.cone.h, 128, 1).translate(0, DIM.cone.h / 2, 0);
  g.torus = new THREE.TorusGeometry(DIM.torus.R, DIM.torus.t, 72, 180);
  g.sphere = new THREE.SphereGeometry(1, 96, 64);
  g.pyramid = new THREE.ConeGeometry(1, 1.32, 3, 1);
  return Object.assign(g, buildBoardly(false));
}

/** Coarse versions of the shapes, used only for the white "sketch" lines (few lines, easy to read). */
function buildWireGeometries() {
  const w = {};
  const p = DIM.plinth;
  w.plinth = new THREE.CylinderGeometry(p.R, p.R, p.H, 28, 2, true).translate(0, -p.H / 2, 0);
  w.sphere = new THREE.SphereGeometry(1, 14, 9);
  w.torus = new THREE.TorusGeometry(DIM.torus.R, DIM.torus.t, 8, 20);
  w.cone = new THREE.ConeGeometry(DIM.cone.r, DIM.cone.h, 14, 3, true).translate(
    0,
    DIM.cone.h / 2,
    0,
  );
  w.pyramid = new THREE.ConeGeometry(1, 1.32, 3, 1);
  const a = DIM.arch;
  const arch = new THREE.Shape();
  arch.moveTo(-a.R, 0);
  arch.lineTo(-a.R, a.L);
  arch.absarc(0, a.L, a.R, Math.PI, 0, true);
  arch.lineTo(a.R, 0);
  arch.lineTo(a.r, 0);
  arch.lineTo(a.r, a.L);
  arch.absarc(0, a.L, a.r, 0, Math.PI, false);
  arch.lineTo(-a.r, 0);
  arch.closePath();
  w.arch = new THREE.ExtrudeGeometry(arch, {
    depth: a.D,
    bevelEnabled: false,
    curveSegments: 8,
  }).translate(0, 0, -a.D / 2);
  const h = DIM.half;
  const half = new THREE.Shape();
  half.moveTo(0, -h.R);
  half.absarc(0, 0, h.R, -Math.PI / 2, Math.PI / 2, false);
  half.closePath();
  w.half = new THREE.ExtrudeGeometry(half, {
    depth: h.D,
    bevelEnabled: false,
    curveSegments: 7,
  }).translate(0, 0, -h.D / 2);
  const q = DIM.quarter;
  const quarter = new THREE.Shape();
  quarter.moveTo(0, 0);
  quarter.lineTo(0, q.Ry);
  quarter.absellipse(0, 0, q.R, q.Ry, Math.PI / 2, Math.PI, false);
  quarter.closePath();
  w.quarter = new THREE.ExtrudeGeometry(quarter, {
    depth: q.D,
    bevelEnabled: false,
    curveSegments: 5,
  }).translate(0, 0, -q.D / 2);
  const s = DIM.stairs;
  const run = s.runs.reduce((x, y) => x + y, 0);
  const steps = new THREE.Shape();
  steps.moveTo(0, 0);
  steps.lineTo(run, 0);
  let x = run;
  let y = 0;
  for (let i = 0; i < s.hs.length; i += 1) {
    y += s.hs[i];
    steps.lineTo(x, y);
    x -= s.runs[i];
    steps.lineTo(x, y);
  }
  steps.closePath();
  w.stairs = new THREE.ExtrudeGeometry(steps, { depth: s.D, bevelEnabled: false }).translate(
    0,
    0,
    -s.D / 2,
  );
  return Object.assign(w, buildBoardly(true));
}

/** Join geometries that have the same attributes (no external helper needed for two). */
function mergeSimple(list) {
  const geos = list.map((geo) => (geo.index ? geo.toNonIndexed() : geo));
  let total = 0;
  for (const geo of geos) total += geo.attributes.position.count;
  const out = {};
  for (const name of ["position", "normal"]) {
    const array = new Float32Array(total * 3);
    let offset = 0;
    for (const geo of geos) {
      array.set(geo.attributes[name].array, offset);
      offset += geo.attributes[name].array.length;
    }
    out[name] = array;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(out.position, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(out.normal, 3));
  return merged;
}

const clay = (color, o = {}) =>
  new THREE.MeshPhysicalMaterial({
    color,
    roughness: o.rough ?? 0.55,
    metalness: 0,
    clearcoat: o.coat ?? 0,
    clearcoatRoughness: 0.45,
    emissive: new THREE.Color(o.glowCol ?? color).multiplyScalar(o.glow ?? 0),
    specularIntensity: o.spec ?? 0.8,
    envMapIntensity: o.env ?? 1,
  });

const PIECES = [
  ["plinth", "plinth", () => clay("#EFE7E4", { rough: 0.62, spec: 0.4 })],
  ["arch", "arch", () => clay("#FD7A5C", { rough: 0.5, glow: 0.08, coat: 0.35 })],
  [
    "ball",
    "sphere",
    () => clay("#F5F2F2", { rough: 0.5, spec: 0.35, glow: 0.05, glowCol: "#FFD9D4" }),
    { scale: DIM.ball.r },
  ],
  ["half", "half", () => clay("#F9C659", { rough: 0.45, spec: 1, glow: 0.3 })],
  ["stairs", "stairs", () => clay("#0350C8", { rough: 0.3, spec: 0.8 })],
  ["quarter", "quarter", () => clay("#E65AA4", { rough: 0.55, glow: 0.06 })],
  ["cone", "cone", () => clay("#EBB52E", { rough: 0.45, spec: 0.9, glow: 0.18 })],
  [
    "torus",
    "torus",
    () => clay("#F5F2F2", { rough: 0.5, spec: 0.35, glow: 0.3, glowCol: "#FFCDB6" }),
  ],
  ["dot", "sphere", () => clay("#0050CC", { rough: 0.48, spec: 1 }), { scale: 0.19 }],
  [
    "fCoral",
    "sphere",
    () => clay("#FD7A5C", { rough: 0.46, spec: 1, glow: 0.06 }),
    { scale: 0.219, float: true },
  ],
  [
    "fNavy",
    "sphere",
    () => clay("#0050CC", { rough: 0.5, spec: 1 }),
    { scale: 0.203, float: true },
  ],
  [
    "fWhite",
    "sphere",
    () => clay("#F5F2F2", { rough: 0.5, spec: 0.35 }),
    { scale: 0.173, float: true },
  ],
  [
    "fPyr",
    "pyramid",
    () => clay("#F47AD2", { rough: 0.5, glow: 0.06 }),
    { scale: 0.428, float: true, squash: [0.4247 / 0.428, 0.4664 / 0.428, 0.4247 / 0.428] },
  ],
];

/* ---------- the story ---------- */
export function createStory(canvas, { reduced = false } = {}) {
  const shapes =
    new URLSearchParams(window.location.search).get("shapes") === "classic"
      ? "classic"
      : DEFAULT_SHAPES;
  const swap = (name) => (shapes === "boardly" ? BOARDLY[name] : undefined);
  const cardSize = shapes === "boardly" ? BOARDLY_CARD_SIZE : CARD_SIZE;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: true,
    powerPreference: "high-performance",
    stencil: false,
  });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.localClippingEnabled = true; // lets two looks share one piece, split by the scan line

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 120);
  const view = { W: 1, H: 1 };

  /* background: a flat colour (wiped from one section's colour to the next) with faint vertical guide lines */
  const bg = {
    uRes: { value: new THREE.Vector2(1, 1) },
    uGridX: { value: [0.0698, 0.2105, 0.3545, 0.4995, 0.6445, 0.7886, 0.9229] },
    uGridW: { value: 1 },
  };
  const bgMesh = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    ),
    new THREE.ShaderMaterial({
      uniforms: bg,
      depthTest: false,
      depthWrite: false,
      vertexShader: "void main(){gl_Position=vec4(position.xy,1.0,1.0);}",
      fragmentShader: `uniform vec2 uRes;uniform float uGridX[7];uniform float uGridW;
void main(){vec2 fc=gl_FragCoord.xy;float g=0.0;for(int i=0;i<7;i++){g=max(g,1.0-smoothstep(0.0,uGridW,abs(fc.x-uGridX[i]*uRes.x)));}
float a=g*0.032;gl_FragColor=vec4(vec3(a),a);}`,
    }),
  );
  bgMesh.frustumCulled = false;
  bgMesh.renderOrder = -1000;
  scene.add(bgMesh);

  /* the floor only catches the pedestal's shadow */
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(16, 64),
    new THREE.ShadowMaterial({
      color: 0x0a1a78,
      opacity: 0.42,
      transparent: true,
      depthWrite: true,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -DIM.plinth.H;
  floor.receiveShadow = true;
  floor.renderOrder = -10;
  scene.add(floor);

  /* light: soft studio sky for reflections, one warm key light that casts the shadows */
  scene.environment = (() => {
    const env = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(40, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { uBlue: { value: new THREE.Color("#205CFA") } },
        vertexShader:
          "varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
        fragmentShader:
          "uniform vec3 uBlue;varying vec3 vD;void main(){float y=vD.y;vec3 top=vec3(0.96,0.95,1.0)*0.95;vec3 hor=vec3(0.66,0.72,0.96)*0.74;vec3 bot=uBlue*0.3+vec3(0.1,0.08,0.12);vec3 c=y>0.0?mix(hor,top,smoothstep(0.0,0.8,y)):mix(hor,bot,smoothstep(0.0,0.35,-y));gl_FragColor=vec4(c,1.0);}",
      }),
    );
    env.add(dome);
    const panel = (w, h, pos, k, color) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(color).multiplyScalar(k),
          side: THREE.DoubleSide,
        }),
      );
      m.position.copy(pos);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    panel(16, 12, new THREE.Vector3(18, 12, 7), 3.4, 0xfff2ee);
    panel(12, 18, new THREE.Vector3(19, -3, 5), 3.6, 0xeef3ff);
    panel(20, 6, new THREE.Vector3(0, 24, -6), 1.2, 0xffffff);
    const pm = new THREE.PMREMGenerator(renderer);
    const tex = pm.fromScene(env, 0, 0.1, 100).texture;
    pm.dispose();
    return tex;
  })();
  scene.environmentIntensity = 0.45;

  const key = new THREE.DirectionalLight(0xfff2ea, 2.5);
  key.position.set(7.4, 11.5, 2.8);
  key.target.position.set(0, 0.8, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {
    left: -6.5,
    right: 6.5,
    top: 6.5,
    bottom: -6.5,
    near: 2,
    far: 40,
  });
  key.shadow.radius = 6;
  key.shadow.blurSamples = 25;
  key.shadow.bias = -0.0012;
  key.shadow.normalBias = 0.025;
  scene.add(key, key.target);
  scene.add(new THREE.HemisphereLight(0xf4f7ff, 0x5a62c0, 0.18));
  const fill = new THREE.DirectionalLight(0x86a6ff, 0.1);
  fill.position.set(-9, 1.5, 3);
  scene.add(fill);

  /* the pieces */
  const geos = buildGeometries();
  const wireGeos = buildWireGeometries();
  const root = new THREE.Group();
  scene.add(root);
  const pieces = {};
  const list = [];
  /* the scan: a horizontal band that glows where it crosses a surface */
  const scanU = { uScanY: { value: -99 }, uGlowK: { value: 0 } };
  const planeLo = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0); // keeps what is below the band
  const planeHi = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // keeps what is above it
  const addScan = (material) => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, scanU);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vWY;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvWY = (modelMatrix * vec4(transformed, 1.0)).y;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying float vWY;uniform float uScanY;uniform float uGlowK;",
        )
        .replace(
          "#include <opaque_fragment>",
          "float sg = 1.0 - smoothstep(0.0, 0.3, abs(vWY - uScanY));\noutgoingLight += vec3(1.0, 0.92, 0.3) * sg * sg * uGlowK;\n#include <opaque_fragment>",
        );
    };
    material.customProgramCacheKey = () => "scan";
    material.polygonOffset = true;
    material.polygonOffsetFactor = 2;
    material.polygonOffsetUnits = 2;
    return material;
  };
  const sketchMat = addScan(new THREE.MeshStandardMaterial({ color: "#16227A", roughness: 0.9 }));
  const wireMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const CLAY = new THREE.Color("#D8D3CC");
  for (const [name, classicGeo, classicMat, classicOpt = {}] of PIECES) {
    const sw = swap(name);
    const geo = sw?.geom ?? classicGeo;
    const makeMat = sw?.mat ?? classicMat;
    const opt = sw ? { ...classicOpt, scale: sw.scale } : classicOpt;
    const group = new THREE.Group();
    const full = addScan(makeMat());
    const mesh = new THREE.Mesh(geos[geo], full);
    const clayLook = addScan(
      new THREE.MeshStandardMaterial({
        color: full.color.clone().lerp(CLAY, 0.8),
        roughness: 0.92,
      }),
    );
    const clayMesh = new THREE.Mesh(geos[geo], clayLook);
    const sketchMesh = new THREE.Mesh(geos[geo], sketchMat);
    mesh.castShadow = !opt.float;
    mesh.receiveShadow = !opt.float;
    if (opt.scale) mesh.scale.setScalar(opt.scale);
    if (opt.squash) mesh.scale.multiply(new THREE.Vector3(...opt.squash));
    for (const m of [clayMesh, sketchMesh]) {
      m.scale.copy(mesh.scale);
      m.castShadow = mesh.castShadow;
      m.receiveShadow = mesh.receiveShadow;
      m.visible = false;
    }
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(wireGeos[geo]), wireMat);
    wire.scale.copy(mesh.scale);
    wire.visible = false;
    group.add(mesh, clayMesh, sketchMesh, wire);
    const piece = {
      name,
      group,
      mesh,
      wire,
      full,
      meshes: { color: mesh, clay: clayMesh, sketch: sketchMesh },
      mats: { color: full, clay: clayLook, sketch: sketchMat },
      float: Boolean(opt.float),
      center: new THREE.Vector3(),
      pk: 0,
      pv: 0,
      lean: 0,
    };
    mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox.getCenter(piece.center).multiplyScalar(opt.scale ?? 1);
    // the box diagonal of the model as placed, so the burst can show every piece at the same size
    piece.extent = mesh.geometry.boundingBox
      .getSize(new THREE.Vector3())
      .multiply(mesh.scale)
      .length();
    root.add(group);
    pieces[name] = piece;
    list.push(piece);
  }
  /* looks: "color" (finished), "clay" (matte) and "sketch" (dark with white lines) */
  const MODE_KEYS = ["color", "clay", "sketch"];
  let current = "color";
  const scan = { on: false, from: "color", to: "color", t: 0 };
  const SCAN_SECONDS = 1.5;
  function showModes(lo, hi) {
    for (const p of list) for (const k of MODE_KEYS) p.meshes[k].visible = k === lo || k === hi;
    const sketchUsed = lo === "sketch" || hi === "sketch";
    for (const p of list) p.wire.visible = sketchUsed;
  }
  function setClips(lo, hi) {
    for (const p of list) {
      for (const k of MODE_KEYS) {
        const want = k === lo ? [planeLo] : k === hi ? [planeHi] : null;
        if ((p.mats[k].clippingPlanes ?? null) !== want) {
          p.mats[k].clippingPlanes = want;
          p.mats[k].needsUpdate = true;
        }
      }
    }
    wireMat.clippingPlanes = lo === "sketch" ? [planeLo] : hi === "sketch" ? [planeHi] : null;
    wireMat.needsUpdate = true;
  }
  /** No sweep running: both clip planes let everything through (lower keeps all, upper keeps nothing). */
  function openClips() {
    planeLo.constant = 99;
    planeHi.constant = -99;
    scanU.uScanY.value = -99;
    scanU.uGlowK.value = 0;
  }
  /** Change the look. Normally a glowing band sweeps up through the sculpture; instant skips that. */
  function setMode(next, instant = false) {
    if (next === current && !scan.on) return;
    const from = scan.on ? scan.to : current;
    current = next;
    if (instant || reduced) {
      scan.on = false;
      openClips();
      setClips(next, null);
      showModes(next, null);
      shadowDirty = true;
      return;
    }
    Object.assign(scan, { on: true, from, to: next, t: 0, t0: performance.now() });
    setClips(next, from);
    showModes(next, from);
  }
  function stepScan(now) {
    scan.t = (now - scan.t0) / (SCAN_SECONDS * 1000); // real time: a slow frame rate cannot stall the sweep
    const k = Math.min(1, scan.t);
    const y = THREE.MathUtils.lerp(-1, 6, ease(k));
    planeLo.constant = y;
    planeHi.constant = -y;
    scanU.uScanY.value = y;
    scanU.uGlowK.value = k < 1 ? 1.7 : 0;
    shadowDirty = true;
    if (k >= 1) {
      scan.on = false;
      openClips();
      setClips(scan.to, null);
      showModes(scan.to, null);
    }
  }

  /* post: ambient occlusion (soft contact darkening) */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 4, 4);
  ao.blendIntensity = 1;
  ao.updateGtaoMaterial({
    radius: 1,
    distanceExponent: 1.3,
    thickness: 1.8,
    scale: 1.8,
    samples: 12,
    distanceFallOff: 1,
    screenSpaceRadius: false,
  });
  if (typeof ao._overrideVisibility === "function") {
    const over = ao._overrideVisibility.bind(ao);
    const back = ao._restoreVisibility.bind(ao);
    ao._overrideVisibility = () => {
      over();
      bgMesh.visible = false;
      floor.visible = false;
    };
    ao._restoreVisibility = () => {
      back();
      bgMesh.visible = true;
      floor.visible = true;
    };
  }
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 9, rings: 3, samples: 16 });
  composer.addPass(ao);
  composer.addPass(new OutputPass());

  /* camera presets: target, distance, elevation, field of view, and where on screen the target sits */
  const portrait = () => view.W / view.H < 1;
  const Pe = () => Math.min(view.W / 2048, view.H / 1152);
  const De = (deg) =>
    THREE.MathUtils.radToDeg(
      2 * Math.atan((Math.tan(THREE.MathUtils.degToRad(deg) / 2) * view.H) / (1152 * Pe())),
    );
  const Ax = (x) => 1 - (2048 * (1 - x) * Pe()) / view.W;
  const Ay = (y) => ((view.H - 1152 * Pe()) / 2 + 1152 * y * Pe()) / view.H;
  // phones that are shorter than 844 px show the sculpture a little smaller, so it still fits between the texts
  const shortness = () => Math.min(1, view.H / 844);
  const CAMS = {
    hero: () =>
      portrait()
        ? {
            t: [0.1, 1.5, 0],
            d: 33 / shortness() ** 1.9,
            el: 0.2,
            fov: 30,
            sx: 0.5,
            sy: 0.6 + (1 - shortness()) * 0.2,
          }
        : {
            t: [0, 0, 0],
            d: 17.755,
            el: 0.2028,
            fov: De(24),
            sx: Ax(0.7031),
            sy: Ay(0.6806),
            lv: 1,
          },
    burst: () => ({
      t: [0, 0, 0],
      d: 21,
      el: 0.02,
      fov: portrait() ? 34 : De(26),
      sx: 0.5,
      sy: 0.5,
    }),
    services: () => ({
      t: [0, 0, 0],
      d: 22,
      el: 0,
      fov: portrait() ? 30 : De(26),
      sx: 0.5,
      sy: 0.5,
    }),
    process: () =>
      portrait()
        ? {
            t: [0.1, 1.5, 0],
            d: 40 / shortness() ** 1.3,
            el: 0.24,
            fov: 30,
            sx: 0.5,
            sy: 0.47 + (1 - shortness()) * 0.1,
          }
        : { t: [0.15, 1.3, 0], d: 18.5, el: 0.22, fov: De(24), sx: Ax(0.69), sy: Ay(0.55), lv: 1 },
    contact: () =>
      portrait()
        ? // phones: the sculpture sits in the empty space under the title and moves with the page
          {
            t: [0.1, 1.5, 0],
            d: 38 / shortness() ** 0.6,
            el: 0.2,
            fov: 30,
            sx: 0.5,
            sy: ctSlot.on ? (ctSlot.mid - sy) / view.H : 0.6,
          }
        : { t: [0.15, 1.35, 0], d: 21.5, el: 0.2, fov: De(24), sx: Ax(0.795), sy: Ay(0.39), lv: 1 },
  };
  CAMS.up = CAMS.services;
  CAMS.gone = CAMS.process;

  const tmpV = new THREE.Vector3();
  function applyCamera(cam, c) {
    cam.fov = c.fov;
    cam.aspect = view.W / view.H;
    const ce = Math.cos(c.el);
    cam.position.set(c.t[0], c.t[1] + c.d * Math.sin(c.el), c.t[2] + c.d * ce);
    tmpV.set(c.t[0], THREE.MathUtils.lerp(c.t[1], cam.position.y, c.lv ?? 0), c.t[2]);
    cam.lookAt(tmpV);
    cam.clearViewOffset();
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const ndc = new THREE.Vector3(...c.t).project(cam);
    cam.setViewOffset(
      view.W,
      view.H,
      ((ndc.x + 1) / 2) * view.W - c.sx * view.W,
      ((1 - ndc.y) / 2) * view.H - c.sy * view.H,
      view.W,
      view.H,
    );
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
  const probe = new THREE.PerspectiveCamera();
  /** The world point (on the z = 0 plane) that appears at screen fraction (nx, ny) for a camera preset. */
  function unprojectTo(c, nx, ny) {
    applyCamera(probe, c);
    const ray = new THREE.Vector3(2 * nx - 1, -(2 * ny - 1), 0.5)
      .unproject(probe)
      .sub(probe.position)
      .normalize();
    return probe.position.clone().addScaledVector(ray, -probe.position.z / ray.z);
  }

  /* poses: for every stage, each piece's position, rotation and scale */
  const euler = new THREE.Euler();
  const pose = (p, r, s = 1, order = "XYZ") => ({
    p: new THREE.Vector3(...p),
    q: new THREE.Quaternion().setFromEuler(euler.set(r[0], r[1], r[2], order)),
    s,
  });
  const poses = {};
  const ring = { cx: 0, cy: 0, rx: 8, ry: 5 };
  function rebuildPoses() {
    const rest = {};
    for (const n of Object.keys(REST)) {
      const at = { ...REST[n], ...swap(n)?.rest };
      rest[n] = pose(at.p, at.r, 1, at.order);
    }
    poses.hero = rest;
    poses.process = rest;
    poses.contact = rest;
    poses.burst = {};
    // the part of the world the camera shows during the burst (the ring is fitted to it)
    const cb = CAMS.burst();
    const tl = unprojectTo(cb, 0, 0);
    const br = unprojectTo(cb, 1, 1);
    ring.cx = (tl.x + br.x) / 2;
    ring.cy = (tl.y + br.y) / 2;
    ring.rx = Math.abs(br.x - tl.x) / 2;
    ring.ry = Math.abs(tl.y - br.y) / 2;
    // in the burst every piece is shown at the same size (its box diagonal is BURST_SIZE)
    for (const n of Object.keys(BURST)) {
      const size =
        n === "plinth" ? 0.45 : (BURST_SIZE * (portrait() ? 0.72 : 1)) / pieces[n].extent;
      poses.burst[n] = pose(BURST[n].p, BURST[n].r, size);
    }
    const c = CAMS.services();
    const slots = [...document.querySelectorAll(".hm-sv-card .hm-sv-slot")];
    const svc = {};
    for (const p of list) {
      const i = CARD_PIECES.indexOf(p.name);
      if (i >= 0 && slots[i]) {
        const box = slots[i].getBoundingClientRect();
        const stick = slots[i].closest(".hm-stick")?.getBoundingClientRect();
        const nx = (box.left + box.width / 2) / view.W;
        const ny = (box.top - (stick ? stick.top : 0) + box.height / 2) / view.H;
        const at = unprojectTo(c, nx, ny);
        const unitsPerPx = (2 * Math.tan(THREE.MathUtils.degToRad(c.fov) / 2) * c.d) / view.H;
        const size = ((portrait() ? 66 : 168 * Pe()) * unitsPerPx) / cardSize[p.name];
        svc[p.name] = {
          ...pose(
            at.sub(p.center.clone().multiplyScalar(size)).toArray(),
            [0.25, 0.1 * i - 0.35, 0],
            size,
          ),
          spin: true,
        };
      } else {
        svc[p.name] = pose(AWAY[p.name] ?? [0, 12, 0], [0.6, 1.2, 0.4], 0.8);
      }
    }
    poses.services = svc;
    const shift = (set, dy) =>
      Object.fromEntries(
        Object.entries(set).map(([n, v]) => [
          n,
          { ...v, p: v.p.clone().add(new THREE.Vector3(0, dy, 0)) },
        ]),
      );
    poses.up = shift(svc, 9);
    poses.gone = shift(rest, -14);
  }

  /* sections: where each one is on the page */
  const secs = {};
  const ctSlot = { on: false, mid: 0 }; // phones: the empty space in the contact block kept for the sculpture
  function measure() {
    const y = window.scrollY;
    const slot = document.querySelector(".hm-ct-slot");
    ctSlot.on = Boolean(slot && slot.offsetHeight > 0);
    if (ctSlot.on) {
      const r = slot.getBoundingClientRect();
      ctSlot.mid = r.top + y + r.height / 2;
    }
    for (const id of SECTION_IDS) {
      const el = document.getElementById(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      secs[id] = { top: r.top + y, h: r.height };
    }
  }
  const win = (id, a, b, y) => {
    const s = secs[id];
    return s ? clamp((y - (s.top + a * view.H)) / ((b - a) * view.H)) : 0;
  };

  /* interaction: pointer parallax and drag-to-turn */
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  let yaw = 0;
  let drag = null;
  const pointer = { x: 0, y: 0, free: false }; // free = over the page itself, not a button or card
  let hovered = null;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  /** Give a piece a push: a quick spring that squashes it and tilts it away from the pointer. */
  function poke(piece, side = 1) {
    piece.pv = 9;
    piece.lean = 0.14 * side;
  }
  const onMove = (e) => {
    mouse.x = (e.clientX / view.W) * 2 - 1;
    mouse.y = (e.clientY / view.H) * 2 - 1;
    pointer.x = mouse.x;
    pointer.y = mouse.y;
    pointer.free = !e.target.closest?.(
      "a, button, input, textarea, label, .hm-sv-card, .hm-track, .hm-modal",
    );
    if (drag) {
      yaw += (e.clientX - drag.x) * 0.012;
      drag.x = e.clientX;
    }
  };
  const onDown = (e) => {
    if (
      e.button !== 0 ||
      e.target.closest("a, button, input, textarea, label, .hm-sv-card, .hm-track")
    )
      return;
    if (!e.target.closest("#hero, #contact, #process")) return;
    drag = { x: e.clientX };
    if (hovered) poke(hovered, mouse.x > 0 ? -1 : 1); // a click pokes again
  };
  const onUp = () => {
    drag = null;
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerdown", onDown);
  window.addEventListener("pointerup", onUp);

  /* quality: if the frames come slowly, draw fewer pixels and then drop the soft contact shading */
  const QUALITY = [1, 0.8, 0.65, 0.5]; // share of the normal pixel count, per level
  let level = window.innerWidth / window.innerHeight < 1 ? 1 : 0; // phones start one step down
  let frames = 0;
  let avg = 1 / 60;
  let slowFor = 0;
  ao.enabled = level < 2;
  function watchSpeed(dtReal) {
    avg += (Math.min(dtReal, 0.25) - avg) * 0.08;
    slowFor = avg > 1 / 40 ? slowFor + 1 : 0;
    if (slowFor > 45 && level < QUALITY.length - 1) {
      level += 1;
      slowFor = 0;
      ao.enabled = level < 2;
      resize();
    }
  }

  /* sizing */
  function resize() {
    const W = window.innerWidth;
    const H = canvas.clientHeight || window.innerHeight;
    view.W = W;
    view.H = H;
    const dpr = Math.max(
      0.6,
      Math.min(window.devicePixelRatio || 1, W * H > 2.4e6 ? 1.25 : 1.75) * QUALITY[level],
    );
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    composer.setPixelRatio(dpr);
    composer.setSize(W, H);
    ao.setSize(Math.max(2, Math.round((W * dpr) / 2)), Math.max(2, Math.round((H * dpr) / 2)));
    bg.uRes.value.set(W * dpr, H * dpr);
    bg.uGridW.value = Math.max(1, dpr);
    if (W / H < 1) bg.uGridX.value = [-1, 0.25, -1, 0.5, -1, 0.75, -1];
    else {
      const k = Math.min(W / 2048, H / 1152);
      bg.uGridX.value = [0.0698, 0.2105, 0.3545, 0.4995, 0.6445, 0.7886, 0.9229].map((t, i) =>
        i < 3 ? (2048 * t * k) / W : 1 - (2048 * (1 - t) * k) / W,
      );
    }
    measure();
    rebuildPoses();
    shadowDirty = true;
  }

  /* each frame */
  let shadowDirty = true;
  let sy = window.scrollY;
  let running = true;
  let last = performance.now();
  let raf = 0;
  const camNow = { t: [0, 0, 0], d: 17, el: 0.2, fov: 24, sx: 0.7, sy: 0.6, lv: 0 };
  const qA = new THREE.Quaternion();

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const rawDt = (now - last) / 1000;
    const dt = Math.min(0.05, rawDt);
    last = now;
    sy = damp(sy, window.scrollY, 14, dt);
    const time = now / 1000;
    mouse.sx = damp(mouse.sx, mouse.x, 4, dt);
    mouse.sy = damp(mouse.sy, mouse.y, 4, dt);

    // which step of the story are we in, and how far
    const w = STEPS.map((s) => win(s.sec, s.a, s.b, sy));
    let r = -1;
    for (let i = 0; i < w.length; i += 1) if (w[i] > 0) r = i;
    const fromName = r < 0 ? "hero" : STAGES[r];
    const toName = r < 0 ? "hero" : STAGES[r + 1];
    const step = r < 0 ? { stagger: 0 } : STEPS[r];
    const wr = r < 0 ? 0 : w[r];
    const from = poses[fromName];
    const to = poses[toName];
    if (!from || !to) return;

    // the ring: how far it has turned (starts with the burst, goes on while the words fill in)
    const rs = secs.manifesto ? secs.manifesto.top - 0.85 * view.H : 0;
    const rLen = secs.manifesto ? secs.manifesto.h - 0.15 * view.H : 1;
    const ringAngle = RING_TURN * clamp((sy - rs) / rLen, 0, 1.3);
    // how far along the tumble (0 at the hero, 3 when landed in the cards): burst + reading + landing
    const pin = secs.manifesto
      ? clamp((sy - secs.manifesto.top) / Math.max(1, secs.manifesto.h - view.H))
      : 0;
    let moved = false;
    for (const p of list) {
      const rank = Math.max(0, ORDER.indexOf(p.name));
      const delay = ORDER.length > 1 ? (rank / (ORDER.length - 1)) * (step.stagger ?? 0) : 0;
      const k = ease(clamp((wr - delay) / Math.max(0.0001, 1 - (step.stagger ?? 0))));
      const a = from[p.name];
      const b = to[p.name];
      const spinning = (k > 0.999 ? b.spin : k < 0.001 ? a.spin : false) && !reduced;
      let pa = a.p;
      let pb = b.p;
      if (!reduced && TUMBLE[p.name] && r >= 0 && r <= 1) {
        if (r === 0) pb = turnRing(b.p, ringAngle, RING_B, ring);
        else pa = turnRing(a.p, ringAngle, RING_A, ring);
      }
      p.group.position.lerpVectors(pa, pb, k);
      qA.slerpQuaternions(a.q, b.q, k);
      p.group.quaternion.copy(qA);
      if (spinning) p.group.rotateY(Math.sin(time * 0.8 + p.center.x) * 0.25);
      p.group.scale.setScalar(THREE.MathUtils.lerp(a.s, b.s, k));
      const tb = TUMBLE[p.name];
      if (tb && !reduced) {
        const amt = (r === 0 ? k : r > 0 ? 1 : 0) + pin + (r === 1 ? k : r > 1 ? 1 : 0);
        if (amt > 0 && amt < 3) {
          // spin about the piece's own axis
          TUMBLE_AXIS.set(tb[0], tb[1], tb[2]).normalize();
          p.group.rotateOnAxis(TUMBLE_AXIS, Math.PI * 2 * tb[3] * (amt / 3));
          moved = true;
        }
      }
      // poke spring: squash wide and flat, then settle (a damped spring)
      p.pv += (-90 * p.pk - 9 * p.pv) * dt;
      p.pk += p.pv * dt;
      if (Math.abs(p.pk) > 0.002 || Math.abs(p.pv) > 0.01) {
        p.group.scale.multiply(
          new THREE.Vector3(1 + 0.16 * p.pk, 1 - 0.28 * p.pk, 1 + 0.16 * p.pk),
        );
        p.group.rotateZ(p.lean * p.pk);
        moved = true;
      }
      if (p.float && !reduced)
        p.group.position.y += Math.sin(time * 0.9 + p.center.length() * 7 + rank) * 0.1;
      if (k > 0 && k < 1) moved = true;
    }
    if (moved || r !== lastStep || wr !== lastW) shadowDirty = true;
    lastStep = r;
    lastW = wr;

    // the floor (shadow catcher) only matters while the sculpture stands on its pedestal
    const restWeight =
      r < 0
        ? 1
        : toName === "hero"
          ? 1
          : r === 0
            ? 1 - wr
            : r === 3
              ? wr
              : r === 4
                ? 1 - wr
                : r === 5
                  ? wr
                  : 0;
    floor.material.opacity = 0.42 * restWeight;
    floor.visible = restWeight > 0.01;

    // camera
    const ca = CAMS[fromName]();
    const cb = CAMS[toName]();
    const kc = ease(wr);
    camNow.t = [0, 1, 2].map((i) => THREE.MathUtils.lerp(ca.t[i], cb.t[i], kc));
    camNow.d = THREE.MathUtils.lerp(ca.d, cb.d, kc);
    camNow.el = THREE.MathUtils.lerp(ca.el, cb.el, kc);
    camNow.fov = THREE.MathUtils.lerp(ca.fov, cb.fov, kc);
    camNow.sx = THREE.MathUtils.lerp(ca.sx, cb.sx, kc);
    camNow.sy = THREE.MathUtils.lerp(ca.sy, cb.sy, kc);
    camNow.lv = THREE.MathUtils.lerp(ca.lv ?? 0, cb.lv ?? 0, kc);
    applyCamera(camera, camNow);

    // which piece is the pointer over? (only while the sculpture stands on its pedestal)
    let over = null;
    if (!reduced && pointer.free && !drag && !scan.on && restWeight > 0.95) {
      ndc.set(pointer.x, -pointer.y);
      raycaster.setFromCamera(ndc, camera);
      const meshes = [];
      for (const p of list) {
        if (p.name === "plinth") continue;
        for (const k of MODE_KEYS) if (p.meshes[k].visible) meshes.push(p.meshes[k]);
      }
      const hit = raycaster.intersectObjects(meshes, false)[0];
      if (hit) over = list.find((p) => Object.values(p.meshes).includes(hit.object)) ?? null;
    }
    if (over !== hovered) {
      hovered = over;
      if (over) poke(over, pointer.x > 0 ? -1 : 1);
      window.dispatchEvent(new CustomEvent("hm-hover", { detail: { over: Boolean(over) } }));
    }

    // a little life: the whole sculpture follows the pointer and the drag
    root.rotation.y = damp(root.rotation.y, yaw + (reduced ? 0 : mouse.sx * 0.16), 6, dt);
    root.rotation.x = damp(root.rotation.x, reduced ? 0 : -mouse.sy * 0.05, 6, dt);

    if (scan.on) stepScan(now);
    frames += 1;
    if (shadowDirty && (frames % 2 === 0 || !moved)) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    composer.render();
    watchSpeed(rawDt);
  }
  let lastStep = -2;
  let lastW = -1;

  let sizedW = 0;
  let sizedH = 0;
  const onResize = () => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (W === sizedW && Math.abs(H - sizedH) < 140) return; // only the browser bar moved
    sizedW = W;
    sizedH = H;
    resize();
  };
  window.addEventListener("resize", onResize);
  const observer = new ResizeObserver(() => {
    measure();
    rebuildPoses();
  });
  observer.observe(document.body);
  sizedW = window.innerWidth;
  sizedH = window.innerHeight;
  resize();
  setMode("color", true);
  raf = requestAnimationFrame(frame);

  return {
    setMode,
    measure() {
      measure();
      rebuildPoses();
    },
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      composer.dispose();
      renderer.dispose();
    },
  };
}
