import mongoose from "mongoose";
import { ROLES } from "@boardly/shared";
import { Board } from "../models/Board.js";
import { Membership } from "../models/Membership.js";
import { User } from "../models/User.js";
import { decodeCursor, encodeCursor } from "../utils/cursor.js";

// Aggregation pipelines do not convert text ids to ObjectIds for us, so we do it ourselves.
const toObjectId = (id) => new mongoose.Types.ObjectId(String(id));

/** Make user-typed search text safe to use inside a regular expression: "a.b" must mean "a.b". */
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Which memberships to include for each tab of the dashboard. */
const ROLE_FILTERS = {
  all: {},
  owned: { role: ROLES.OWNER },
  joined: { role: { $ne: ROLES.OWNER } },
};

/**
 * The dashboard's board list: every board the user owns or has joined, most recently opened first.
 *
 * Everything happens in ONE database round trip (an "aggregation pipeline"), so the cost does not
 * grow with a separate query per board:
 *
 *   1. start from the user's memberships (that is what "boards I belong to" means)
 *   2. attach each membership's board
 *   3. optionally keep only boards whose name matches the search text
 *   4. sort, continue after the cursor, take one page (+1 to learn whether another page exists)
 *   5. only for the boards on this page, attach the owner's name and the number of members
 */
export function createBoardListService() {
  async function listMyBoards(userId, { filter, q, limit, cursor }) {
    const pipeline = [
      // 1. the user's memberships, narrowed by the tab they chose
      { $match: { userId: toObjectId(userId), ...ROLE_FILTERS[filter] } },

      // 2. the board of each membership. A membership whose board no longer exists simply
      //    disappears here (the $unwind drops it), so half-deleted boards are never listed.
      {
        $lookup: {
          from: Board.collection.name,
          localField: "boardId",
          foreignField: "_id",
          as: "board",
        },
      },
      { $unwind: "$board" },
    ];

    // 3. search: a case-insensitive "contains" on the board name, with the text taken literally
    if (q) pipeline.push({ $match: { "board.name": { $regex: escapeRegex(q), $options: "i" } } });

    // 4. newest-opened first. `_id` breaks ties, so the order is the same on every request.
    if (cursor) {
      const { openedAt, id } = decodeCursor(cursor);
      pipeline.push({
        $match: {
          $or: [
            { lastOpenedAt: { $lt: openedAt } },
            { lastOpenedAt: openedAt, _id: { $lt: toObjectId(id) } },
          ],
        },
      });
    }
    pipeline.push({ $sort: { lastOpenedAt: -1, _id: -1 } }, { $limit: limit + 1 });

    // 5. extras, looked up only for the (at most limit + 1) rows that survived
    pipeline.push(
      {
        $lookup: {
          from: User.collection.name,
          localField: "board.ownerId",
          foreignField: "_id",
          pipeline: [{ $project: { displayName: 1 } }],
          as: "owner",
        },
      },
      {
        $lookup: {
          from: Membership.collection.name,
          localField: "boardId",
          foreignField: "boardId",
          pipeline: [{ $count: "total" }],
          as: "memberCount",
        },
      },
    );

    const rows = await Membership.aggregate(pipeline);

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);

    return {
      items: page.map((row) => ({
        id: String(row.board._id),
        name: row.board.name,
        role: row.role,
        ownerName: row.owner[0]?.displayName ?? "Unknown user",
        memberCount: row.memberCount[0]?.total ?? 0,
        lastActivityAt: row.board.lastActivityAt,
        lastOpenedAt: row.lastOpenedAt,
      })),
      // null when this was the last page
      nextCursor: hasMore
        ? encodeCursor({ openedAt: page.at(-1).lastOpenedAt, id: page.at(-1)._id })
        : null,
    };
  }

  return { listMyBoards };
}
