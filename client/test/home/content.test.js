// The home page's words and colours (client/src/home/content.js): checked for the things that are
// easy to break when the copy is edited - the nav points at real sections, the counts are right,
// and every colour pair is readable (WCAG AA).
import { describe, expect, it } from "vitest";
import {
  CLIENTS,
  CONTRAST_PAIRS,
  NAV,
  PROCESS,
  RECOGNITION,
  SECTIONS,
  SERVICES,
  WORK,
} from "../../src/home/content.js";

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a, b) {
  const luminance = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe("home content", () => {
  it("has seven sections with unique ids", () => {
    expect(SECTIONS).toHaveLength(7);
    expect(new Set(SECTIONS.map((s) => s.id)).size).toBe(7);
  });

  it("every nav link goes to a section that exists", () => {
    const ids = SECTIONS.map((s) => s.id);
    for (const item of NAV) {
      expect(ids).toContain(item.go);
      expect(item.href).toBe(`#${item.go}`);
    }
  });

  it("has four features (one 3D piece each), four cases, three steps and some milestones", () => {
    expect(SERVICES.items).toHaveLength(4);
    expect(new Set(SERVICES.items.map((i) => i.id)).size).toBe(4);
    expect(WORK.cases).toHaveLength(4);
    expect(PROCESS.steps).toHaveLength(3);
    expect(CLIENTS.tiles).toHaveLength(6);
    expect(RECOGNITION.rows.length).toBeGreaterThanOrEqual(3);
  });
});

describe("home colours", () => {
  for (const pair of CONTRAST_PAIRS) {
    it(`${pair.name} is readable`, () => {
      expect(contrast(pair.text, pair.bg)).toBeGreaterThanOrEqual(pair.large ? 3 : 4.5);
    });
  }
});
