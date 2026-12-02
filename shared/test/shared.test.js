import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  EVENTS,
  INVITE_CODE_ALPHABET,
  INVITE_ROLES,
  MAX_SOCKET_PAYLOAD_BYTES,
  OP_REJECT_REASONS,
  ROLES,
  can,
  roleAtLeast,
} from "../src/index.js";

describe("roles", () => {
  it("orders viewer < editor < owner", () => {
    expect(roleAtLeast(ROLES.OWNER, ROLES.EDITOR)).toBe(true);
    expect(roleAtLeast(ROLES.EDITOR, ROLES.EDITOR)).toBe(true);
    expect(roleAtLeast(ROLES.VIEWER, ROLES.EDITOR)).toBe(false);
  });

  it("denies unknown roles", () => {
    expect(roleAtLeast("admin", ROLES.VIEWER)).toBe(false);
    expect(can("admin", ACTIONS.BOARD_VIEW)).toBe(false);
    expect(can(undefined, ACTIONS.BOARD_VIEW)).toBe(false);
  });

  it("matches the permission matrix (PRD §3.2)", () => {
    // viewer: read-only
    expect(can(ROLES.VIEWER, ACTIONS.BOARD_VIEW)).toBe(true);
    expect(can(ROLES.VIEWER, ACTIONS.BOARD_EXPORT)).toBe(true);
    expect(can(ROLES.VIEWER, ACTIONS.ELEMENT_EDIT)).toBe(false);
    expect(can(ROLES.VIEWER, ACTIONS.HISTORY_UNDO)).toBe(false);
    // editor: edits but cannot administer
    expect(can(ROLES.EDITOR, ACTIONS.ELEMENT_EDIT)).toBe(true);
    expect(can(ROLES.EDITOR, ACTIONS.BOARD_SHARE)).toBe(false);
    expect(can(ROLES.EDITOR, ACTIONS.MEMBER_MANAGE)).toBe(false);
    expect(can(ROLES.EDITOR, ACTIONS.BOARD_DELETE)).toBe(false);
    // owner: administers, but cannot "leave" (must delete)
    expect(can(ROLES.OWNER, ACTIONS.BOARD_SHARE)).toBe(true);
    expect(can(ROLES.OWNER, ACTIONS.BOARD_DELETE)).toBe(true);
    expect(can(ROLES.OWNER, ACTIONS.BOARD_LEAVE)).toBe(false);
    expect(can(ROLES.EDITOR, ACTIONS.BOARD_LEAVE)).toBe(true);
    expect(can(ROLES.VIEWER, ACTIONS.BOARD_LEAVE)).toBe(true);
  });

  it("never allows owner as an invite role", () => {
    expect(INVITE_ROLES).not.toContain(ROLES.OWNER);
  });
});

describe("constants and events", () => {
  it("has unique socket event names in domain:action form", () => {
    const names = Object.values(EVENTS);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z]+:[a-z-]+$|^error$/);
  });

  it("has unique op reject reasons", () => {
    const reasons = Object.values(OP_REJECT_REASONS);
    expect(new Set(reasons).size).toBe(reasons.length);
  });

  it("uses an unambiguous invite alphabet", () => {
    expect(INVITE_CODE_ALPHABET).not.toMatch(/[01OI]/);
    expect(new Set(INVITE_CODE_ALPHABET).size).toBe(INVITE_CODE_ALPHABET.length);
  });

  it("caps socket payloads at 1 MiB", () => {
    expect(MAX_SOCKET_PAYLOAD_BYTES).toBe(1_048_576);
  });
});
