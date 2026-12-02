/**
 * Copy text to the clipboard. Returns true if it worked, false if the browser refused
 * (for example on an insecure page) - the caller can then tell the user to copy it by hand.
 */
export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
