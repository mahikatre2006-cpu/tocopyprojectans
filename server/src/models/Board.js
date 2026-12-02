import mongoose from "mongoose";

// A board is the saved whiteboard itself. Who may open it lives in the Membership collection;
// what is drawn on it lives in the Element collection (added in a later module).
const boardSchema = new mongoose.Schema(
  {
    // The 1-80 character rule is enforced by the shared Zod schema. This limit is only a safety net,
    // because Mongoose counts UTF-16 units rather than characters.
    name: { type: String, required: true, trim: true, maxlength: 320 },

    // The user who created the board. Never changes (ownership transfer is out of scope).
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },

    // How many elements are on the board; used to enforce the per-board limit later.
    elementCount: { type: Number, default: 0 },

    // Last time something changed. The dashboard sorts by this.
    lastActivityAt: { type: Date, default: Date.now, index: -1 },
  },
  { timestamps: true },
);

export const Board = mongoose.models.Board ?? mongoose.model("Board", boardSchema);

/** The only board shape that leaves the server. `role` is the caller's role on this board. */
export function toPublicBoard(board, role) {
  return {
    id: String(board._id),
    name: board.name,
    ownerId: String(board.ownerId),
    role,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    lastActivityAt: board.lastActivityAt,
  };
}
