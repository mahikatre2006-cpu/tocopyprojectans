/** An invite code in a URL is a secret, so it is hidden wherever a URL is logged: /invites/[code]/join */
export function hideInviteCode(url) {
  return url.replace(/(\/invites\/)[^/?]+/, "$1[code]");
}
