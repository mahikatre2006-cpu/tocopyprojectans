// Runs before and after the end-to-end tests: deletes every throwaway user the tests created
// (e-mail `e2e-...@example.test`) together with their boards, memberships, invites and elements.
// It only touches the TEST database and never other users.
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import {
  Board,
  Element,
  initModels,
  Invite,
  Membership,
  RefreshToken,
  User,
} from "../server/src/models/index.js";

dotenv.config({ path: fileURLToPath(new URL("../server/.env", import.meta.url)), quiet: true });

export default async function cleanup() {
  const connection = await mongoose.connect(process.env.MONGODB_TEST_URI, {
    serverSelectionTimeoutMS: 15_000,
  });
  try {
    if (!/test/i.test(connection.connection.name)) throw new Error("not a test database");
    await initModels();
    // The end-to-end users, and the demo seed's users (a test creates those to check the demo board).
    const users = await User.find(
      { email: /^(e2e-[a-z0-9-]+|demo\.[a-z]+)@example\.test$/ },
      "_id",
    ).lean();
    const userIds = users.map((user) => user._id);
    const boardIds = (await Board.find({ ownerId: { $in: userIds } }, "_id").lean()).map(
      (board) => board._id,
    );
    await Promise.all([
      Element.deleteMany({ boardId: { $in: boardIds } }),
      Invite.deleteMany({ boardId: { $in: boardIds } }),
      Membership.deleteMany({
        $or: [{ boardId: { $in: boardIds } }, { userId: { $in: userIds } }],
      }),
      RefreshToken.deleteMany({ userId: { $in: userIds } }),
    ]);
    await Board.deleteMany({ _id: { $in: boardIds } });
    await User.deleteMany({ _id: { $in: userIds } });
  } finally {
    await mongoose.disconnect();
  }
}
