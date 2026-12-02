// The documentation must match the code (PRD M16): an event, an error reason, a route, a collection, a
// field or an index that exists in the code but is missing from its page fails here, so a page cannot
// quietly go out of date. No database connection is needed.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { EVENTS, OP_REJECT_REASONS } from "@boardly/shared";
import { createApp } from "../src/app.js";
import { Board, Element, Invite, Membership, RefreshToken, User } from "../src/models/index.js";
import { HIGH_LIMITS, testEnv, testLogger } from "./helpers.js";
import { listRoutes } from "./routeList.js";

const doc = (name) =>
  readFileSync(fileURLToPath(new URL(`../../docs/${name}`, import.meta.url)), "utf8");

describe("docs/REALTIME_EVENTS.md", () => {
  const page = doc("REALTIME_EVENTS.md");

  it("lists every socket event", () => {
    for (const [constant, name] of Object.entries(EVENTS)) {
      expect(page, `${constant} (${name})`).toContain(`\`${name}\``);
    }
  });

  it("explains every reason an operation can be rejected", () => {
    for (const reason of Object.values(OP_REJECT_REASONS)) {
      expect(page, reason).toContain(`\`${reason}\``);
    }
  });
});

describe("docs/API.md", () => {
  const page = doc("API.md");
  const env = testEnv();
  const app = createApp({
    env,
    logger: testLogger(env),
    getDbStatus: () => "up",
    limits: HIGH_LIMITS,
    authService: {},
    findMembership: vi.fn(async () => null),
  });

  it("has a section for every route the server answers", () => {
    const routes = listRoutes(app);
    expect(routes.length).toBeGreaterThanOrEqual(20);
    for (const { method, path } of routes) {
      expect(page, `${method} ${path}`).toContain(`### ${method} ${path}\n`);
    }
  });
});

describe("docs/DATA_MODELS.md", () => {
  const page = doc("DATA_MODELS.md");
  const sections = Object.fromEntries(
    page
      .split(/^## /m)
      .slice(1)
      .map((section) => [section.split("\n")[0].trim(), section]),
  );
  const AUTOMATIC = new Set(["_id", "__v", "createdAt", "updatedAt"]);

  for (const model of [User, Board, Membership, Invite, RefreshToken, Element]) {
    const collection = model.collection.name;

    it(`describes the ${collection} collection, every field and every index`, () => {
      const section = sections[collection];
      expect(section, `a "## ${collection}" section`).toBeDefined();

      for (const field of Object.keys(model.schema.paths)) {
        if (AUTOMATIC.has(field)) continue;
        expect(section, `${collection}.${field}`).toContain(`\`${field}\``);
      }
      for (const [keys] of model.schema.indexes()) {
        for (const field of Object.keys(keys)) {
          expect(section, `${collection} index on ${field}`).toContain(field);
        }
      }
    });
  }
});
