// Ids for new elements are made in the browser (so a drawing appears instantly, before any server
// is involved): 21 random URL-safe characters - far too many combinations for two ever to clash.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"; // 64 characters
const ID_LENGTH = 21;

export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
  let id = "";
  // 64 characters = 6 bits, so masking a random byte with 63 picks each character equally often.
  for (const byte of bytes) id += ALPHABET[byte & 63];
  return id;
}
