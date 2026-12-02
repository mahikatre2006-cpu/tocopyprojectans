import { MAX_POINTS_PER_STROKE } from "@boardly/shared";
import { distanceToSegment } from "../engine/geometry.js";

// Turns the many points collected while dragging a pen into a small stroke that is cheap to store
// and send. Points are flat lists: [x0, y0, x1, y1, ...].

// `+ 0` turns -0 into 0, so a stroke never stores or shows a negative zero.
const round1 = (n) => Math.round(n * 10) / 10 + 0;

// Most strokes need a few thousand distance checks. A freak one (a 20 000-point zigzag) could need
// hundreds of millions, so the work is capped; past the cap the rest is left coarse instead of
// freezing the page.
const WORK_BUDGET = 2_000_000;

/**
 * Ramer-Douglas-Peucker: keep the two end points, then keep the point that sticks out furthest from
 * the straight line between them - but only if it sticks out more than `tolerance`. Repeat for each
 * half. Points that hardly change the shape are dropped.
 * (It uses a to-do list instead of calling itself, so a very long stroke cannot overflow the stack,
 * and it gives up refining after WORK_BUDGET distance checks.)
 */
export function simplifyPoints(points, tolerance) {
  const count = points.length / 2;
  if (count <= 2) return points.slice();

  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;

  const todo = [[0, count - 1]];
  let work = 0;
  while (todo.length > 0 && work < WORK_BUDGET) {
    const [first, last] = todo.pop();
    work += last - first;
    let farthest = -1;
    let farthestDistance = 0;

    for (let i = first + 1; i < last; i++) {
      const distance = distanceToSegment(
        points[i * 2],
        points[i * 2 + 1],
        points[first * 2],
        points[first * 2 + 1],
        points[last * 2],
        points[last * 2 + 1],
      );
      if (distance > farthestDistance) {
        farthestDistance = distance;
        farthest = i;
      }
    }

    if (farthest !== -1 && farthestDistance > tolerance) {
      keep[farthest] = 1;
      todo.push([first, farthest], [farthest, last]);
    }
  }

  const result = [];
  for (let i = 0; i < count; i++) if (keep[i]) result.push(points[i * 2], points[i * 2 + 1]);
  return result;
}

/**
 * Make the stored form of a stroke from the raw points of a drag (world units).
 *   - simplifies with a tolerance of about 0.6 screen pixels, so it looks identical at this zoom
 *   - rounds to 1 decimal
 *   - never keeps more than MAX_POINTS_PER_STROKE points (it simplifies harder if needed)
 * Returns { x, y, points }: the start position, and the points measured from it.
 */
export function buildStroke(points, zoom, maxPoints = MAX_POINTS_PER_STROKE) {
  let tolerance = 0.6 / zoom;
  let kept = simplifyPoints(points, tolerance);

  for (let tries = 0; kept.length / 2 > maxPoints && tries < 20; tries++) {
    tolerance *= 2;
    kept = simplifyPoints(points, tolerance);
  }
  if (kept.length / 2 > maxPoints) kept = kept.slice(0, maxPoints * 2); // cannot really happen

  const x = round1(kept[0]);
  const y = round1(kept[1]);
  const relative = [];
  for (let i = 0; i < kept.length; i += 2) {
    relative.push(round1(kept[i] - x), round1(kept[i + 1] - y));
  }
  return { x, y, points: relative };
}
