import { Board } from "./Board.js";
import { Element } from "./Element.js";
import { Invite } from "./Invite.js";
import { Membership } from "./Membership.js";
import { RefreshToken } from "./RefreshToken.js";
import { User } from "./User.js";

export { Board, Element, Invite, Membership, RefreshToken, User };

/** Build indexes (unique email, unique invite code, one membership per user per board, ...). */
export async function initModels() {
  await Promise.all([
    User.init(),
    RefreshToken.init(),
    Board.init(),
    Element.init(),
    Membership.init(),
    Invite.init(),
  ]);
}
