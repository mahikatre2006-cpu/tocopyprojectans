import { z } from "zod";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, PASSWORD_MAX, PASSWORD_MIN } from "../constants.js";

// Shared by the server (request validation) and the client (inline form errors).

export const emailSchema = z
  .string({ error: "Email is required." })
  .trim()
  .toLowerCase()
  .max(254, "Email is too long.")
  .pipe(z.email("Enter a valid email address."));

export const passwordSchema = z
  .string({ error: "Password is required." })
  .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters.`)
  .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters.`)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), {
    message: "Password must contain at least one letter and one number.",
  });

// Length is measured in Unicode code points so emoji/accents are not over-counted.
export const displayNameSchema = z
  .string({ error: "Display name is required." })
  .trim()
  .refine((v) => [...v].length >= DISPLAY_NAME_MIN, {
    message: `Display name must be at least ${DISPLAY_NAME_MIN} characters.`,
  })
  .refine((v) => [...v].length <= DISPLAY_NAME_MAX, {
    message: `Display name must be at most ${DISPLAY_NAME_MAX} characters.`,
  });

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});

// Login deliberately does not re-apply the password policy: old or odd passwords must still fail
// with the generic "Invalid email or password" message, not a policy hint.
export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({ error: "Password is required." })
    .min(1, "Password is required.")
    .max(PASSWORD_MAX),
});

export const profileUpdateSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    currentPassword: z.string().max(PASSWORD_MAX).optional(),
    newPassword: passwordSchema.optional(),
  })
  .refine((v) => v.displayName !== undefined || v.newPassword !== undefined, {
    message: "Nothing to update.",
    path: ["displayName"],
  })
  .refine((v) => v.newPassword === undefined || (v.currentPassword ?? "").length > 0, {
    message: "Enter your current password to set a new one.",
    path: ["currentPassword"],
  });

/** Turn a ZodError into { fieldName: "first message" } for inline form errors. */
export function fieldErrors(error) {
  const out = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
