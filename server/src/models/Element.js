import mongoose from "mongoose";
import { ELEMENT_TYPES } from "@boardly/shared";

// One document per thing drawn on a board (a stroke, shape, text or sticky note).
// What is inside `data` depends on `type` and is checked with the shared rules (ELEMENT_DATA_SCHEMAS)
// before anything is stored, so the database never sees an unchecked element.
const elementSchema = new mongoose.Schema(
  {
    boardId: { type: mongoose.Schema.Types.ObjectId, ref: "Board", required: true },
    // Made by the browser that drew it (21 random characters), unique within the board.
    id: { type: String, required: true },
    type: { type: String, enum: ELEMENT_TYPES, required: true },
    // Stacking order: higher is drawn on top.
    z: { type: Number, required: true },
    // Goes up by one with every change. Clients use it to ignore news they already have.
    rev: { type: Number, default: 1 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false },
);

// "Find or change this element on this board", and no two elements share an id.
elementSchema.index({ boardId: 1, id: 1 }, { unique: true });
// "Everything on this board in drawing order": the snapshot sent to a person who opens the board.
elementSchema.index({ boardId: 1, z: 1, id: 1 });

export const Element = mongoose.models.Element ?? mongoose.model("Element", elementSchema);

/** The only element shape that leaves the server. */
export function toWireElement(doc) {
  return { id: doc.id, type: doc.type, z: doc.z, rev: doc.rev, data: doc.data };
}
