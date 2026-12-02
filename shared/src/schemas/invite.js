import { z } from "zod";
import { INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH } from "../constants.js";
import { INVITE_ROLES } from "../roles.js";

// Rules for invites, shared by the server and the client forms.
//
// An invite is a short secret code. The same code works two ways: inside a link
// (https://<app>/join/K7Q2M9XPA4) or typed by hand as a "room code".

/** How long a new invite stays valid, in days. `null` means it never expires. */
export const INVITE_EXPIRY_DAYS = Object.freeze([1, 7, 30]);
export const DEFAULT_INVITE_EXPIRY_DAYS = 7;

/** Upper bound for "how many people may use this invite". */
export const MAX_INVITE_USES = 1000;

const CODE_PATTERN = new RegExp(`^[${INVITE_CODE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`);

/**
 * Clean up what a person typed or pasted: remove spaces and dashes, make it upper case.
 * "k7q2m-9xpa4" -> "K7Q2M9XPA4". Always returns a string (empty if the input was not text).
 */
export function normalizeInviteCode(input) {
  if (typeof input !== "string") return "";
  return input.replace(/[\s-]/g, "").toUpperCase();
}

/** True when the text is a well-formed invite code (right length, only allowed characters). */
export function isInviteCode(value) {
  return typeof value === "string" && CODE_PATTERN.test(value);
}

// A code as typed by a person: it is cleaned up first, then checked.
export const inviteCodeSchema = z
  .string({ error: "Enter the room code." })
  .transform(normalizeInviteCode)
  .pipe(
    z.string().regex(CODE_PATTERN, `A room code has ${INVITE_CODE_LENGTH} letters and numbers.`),
  );

// Joining by typing a code (POST /api/join).
export const joinByCodeSchema = z.object({ code: inviteCodeSchema });

// Creating an invite. Only "editor" and "viewer" can be handed out - never "owner".
export const createInviteSchema = z.object({
  role: z.enum(INVITE_ROLES, { error: "Choose Editor or Viewer." }),
  // 1, 7 or 30 days, or null for "never". Left out -> 7 days.
  expiresInDays: z
    .union([z.literal(1), z.literal(7), z.literal(30), z.null()], {
      error: "Choose how long the link should last.",
    })
    .default(DEFAULT_INVITE_EXPIRY_DAYS),
  // How many people may use it. null (or left out) -> unlimited.
  maxUses: z
    .number({ error: "Enter a whole number." })
    .int("Enter a whole number.")
    .min(1, "Must be at least 1.")
    .max(MAX_INVITE_USES, `Must be at most ${MAX_INVITE_USES}.`)
    .nullable()
    .default(null),
});

// The owner changing a member's role. The owner role itself can never be handed out.
export const changeRoleSchema = z.object({
  role: z.enum(INVITE_ROLES, { error: "Choose Editor or Viewer." }),
});
