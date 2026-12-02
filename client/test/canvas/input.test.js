import { describe, expect, it } from "vitest";
import { pinchStep, wheelAction } from "../../src/features/canvas/engine/input.js";

const wheel = (overrides) => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...overrides,
});

describe("wheelAction", () => {
  it("Ctrl + wheel zooms: scrolling up zooms in, down zooms out", () => {
    const zoomIn = wheelAction(wheel({ ctrlKey: true, deltaY: -100 }));
    const zoomOut = wheelAction(wheel({ ctrlKey: true, deltaY: 100 }));

    expect(zoomIn.type).toBe("zoom");
    expect(zoomIn.factor).toBeGreaterThan(1);
    expect(zoomOut.factor).toBeLessThan(1);
  });

  it("Cmd + wheel (Mac) zooms too, and a trackpad pinch (reported as Ctrl + wheel) zooms gently", () => {
    expect(wheelAction(wheel({ metaKey: true, deltaY: -50 })).type).toBe("zoom");
    const pinch = wheelAction(wheel({ ctrlKey: true, deltaY: -2 }));
    expect(pinch.factor).toBeGreaterThan(1);
    expect(pinch.factor).toBeLessThan(1.01);
  });

  it("zooming in then out by the same amount comes back to where it started", () => {
    const inFactor = wheelAction(wheel({ ctrlKey: true, deltaY: -80 })).factor;
    const outFactor = wheelAction(wheel({ ctrlKey: true, deltaY: 80 })).factor;
    expect(inFactor * outFactor).toBeCloseTo(1, 10);
  });

  it("a plain wheel / trackpad scroll pans the board (the board follows the scroll)", () => {
    expect(wheelAction(wheel({ deltaX: 10, deltaY: 30 }))).toEqual({
      type: "pan",
      dx: -10,
      dy: -30,
    });
  });

  it("Shift + wheel on a mouse pans sideways", () => {
    expect(wheelAction(wheel({ shiftKey: true, deltaY: 40 }))).toEqual({
      type: "pan",
      dx: -40,
      dy: 0,
    });
  });

  it("converts line- and page-based wheels to pixels", () => {
    expect(wheelAction(wheel({ deltaMode: 1, deltaY: 3 })).dy).toBe(-48); // 3 lines x 16 px
    expect(wheelAction(wheel({ deltaMode: 2, deltaY: 1 })).dy).toBe(-800); // 1 page
  });
});

describe("pinchStep", () => {
  const fingers = (a, b) => [
    { x: a[0], y: a[1] },
    { x: b[0], y: b[1] },
  ];

  it("spreading the fingers zooms in around their middle", () => {
    const step = pinchStep(fingers([100, 100], [200, 100]), fingers([50, 100], [250, 100]));
    expect(step.factor).toBe(2);
    expect(step.center).toEqual({ x: 150, y: 100 });
    expect(step.dx).toBe(0);
    expect(step.dy).toBe(0);
  });

  it("pinching the fingers together zooms out", () => {
    const step = pinchStep(fingers([0, 0], [200, 0]), fingers([50, 0], [150, 0]));
    expect(step.factor).toBe(0.5);
  });

  it("moving both fingers the same way pans without zooming", () => {
    const step = pinchStep(fingers([100, 100], [200, 100]), fingers([130, 90], [230, 90]));
    expect(step.factor).toBe(1);
    expect(step.dx).toBe(30);
    expect(step.dy).toBe(-10);
  });

  it("does not divide by zero when the fingers started on the same spot", () => {
    const step = pinchStep(fingers([100, 100], [100, 100]), fingers([90, 100], [110, 100]));
    expect(step.factor).toBe(1);
  });
});
