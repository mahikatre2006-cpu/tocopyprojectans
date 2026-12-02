// Small helpers for showing people's names.

export const NAME_MAX_CHARS = 16; // longer names are cut on cursor labels and in toasts (PRD M9-03)

/** A name cut to `max` characters with an ellipsis. Counts whole characters, so emoji are not split. */
export function truncateName(name, max = NAME_MAX_CHARS) {
  const characters = [...String(name ?? "").trim()];
  if (characters.length <= max) return characters.join("");
  return `${characters.slice(0, max - 1).join("")}…`;
}

/** One or two capital letters for an avatar: "Maya Chen" -> "MC", "bob" -> "B". */
export function initialsOf(name) {
  const words = [
    ...String(name ?? "")
      .trim()
      .split(/\s+/),
  ].filter(Boolean);
  const first = [...(words[0] ?? "?")][0];
  const second = words.length > 1 ? [...words.at(-1)][0] : "";
  return `${first}${second}`.toUpperCase();
}

export const ROLE_NAMES = { owner: "Owner", editor: "Editor", viewer: "Viewer" };
