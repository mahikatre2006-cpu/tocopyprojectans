// Made-up elements for trying the canvas out (the performance lab and the tests).
// The numbers are random but repeatable: the same seed always gives the same board.

/** A small repeatable random number generator (mulberry32): each call returns a number in [0, 1). */
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const INK = ["#F1F5F9", "#13A8FF", "#A8EFCF", "#FFC4A6", "#FFE066", "#F783AC", "#B197FC"];
const NOTE_COLORS = ["#A8EFCF", "#FFC4A6", "#13A8FF", "#FFE066", "#F783AC", "#B197FC"];
const WORDS = [
  "idea",
  "plan",
  "sprint",
  "review",
  "design",
  "launch",
  "budget",
  "risks",
  "demo",
  "notes",
];

/**
 * `count` elements spread over a 12 000 x 7 000 area: about 60 % freehand strokes (20-80 points),
 * 20 % shapes, 10 % text and 10 % sticky notes. This mix is what a busy board looks like.
 */
export function makeSampleElements(count, seed = 1) {
  const random = seededRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const between = (min, max) => min + random() * (max - min);

  const elements = [];
  for (let i = 0; i < count; i++) {
    const kind = random();
    const x = between(-6000, 6000);
    const y = between(-3500, 3500);
    const base = { id: `sample-${seed}-${i}`, z: i };

    if (kind < 0.6) {
      // A wandering line: each point is a small step from the last one.
      const pointCount = 20 + Math.floor(random() * 60);
      const points = [0, 0];
      let px = 0;
      let py = 0;
      for (let p = 1; p < pointCount; p++) {
        px += between(-6, 6);
        py += between(-6, 6);
        points.push(px, py);
      }
      elements.push({
        ...base,
        type: "stroke",
        data: { x, y, points, color: pick(INK), width: pick([2, 4, 8]), opacity: 1 },
      });
    } else if (kind < 0.8) {
      const shape = pick(["rect", "ellipse", "line", "arrow"]);
      elements.push({
        ...base,
        type: "shape",
        data: {
          kind: shape,
          x,
          y,
          w: between(40, 220),
          h: between(30, 160),
          x2: between(-150, 150),
          y2: between(-100, 100),
          stroke: pick(INK),
          strokeWidth: pick([2, 3, 5]),
          fill: random() < 0.3 ? pick(NOTE_COLORS) : null,
        },
      });
    } else if (kind < 0.9) {
      elements.push({
        ...base,
        type: "text",
        data: {
          x,
          y,
          text: `${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)}`,
          fontSize: pick([16, 20, 28]),
          color: pick(INK),
          w: null,
        },
      });
    } else {
      elements.push({
        ...base,
        type: "note",
        data: {
          x,
          y,
          w: 200,
          h: 200,
          text: `${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)}`,
          color: pick(NOTE_COLORS),
          fontSize: 18,
        },
      });
    }
  }
  return elements;
}
