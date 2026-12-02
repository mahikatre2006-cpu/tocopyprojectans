import { randomInt } from "node:crypto";
import { INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH } from "@boardly/shared";

/**
 * A new random invite code, e.g. "K7Q2M9XPA4".
 *
 * Uses the operating system's secure random generator (crypto.randomInt), so codes cannot be
 * predicted. 10 characters from 32 symbols is about 50 bits - far too many to guess, especially
 * together with the rate limit on joining.
 */
export function generateInviteCode() {
  let code = "";
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return code;
}
