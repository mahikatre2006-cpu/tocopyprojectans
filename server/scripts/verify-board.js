/* eslint-disable no-console -- a command-line tool exists to print its result */
// Usage:  npm run verify:board -- <boardId> [--url http://localhost:4000]
//
// Checks that what people receive when they open a board matches what is stored (PRD M10-08).
// The server must be running. Exit code 0 = everything matches, 1 = differences, 2 = could not check.
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { loadEnv } from "../src/config/env.js";
import { verifyBoard } from "../src/tools/verifyBoard.js";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });

const args = process.argv.slice(2);
const boardId = args.find((arg) => /^[0-9a-f]{24}$/i.test(arg));
const urlFlag = args.indexOf("--url");

if (!boardId) {
  console.error("Usage: npm run verify:board -- <boardId> [--url http://localhost:4000]");
  process.exit(2);
}

try {
  const env = loadEnv();
  const url = urlFlag >= 0 ? args[urlFlag + 1] : `http://localhost:${env.PORT}`;
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 });

  const report = await verifyBoard({ boardId, env, url });
  const { counts, diff } = report;
  console.log(`Board "${report.board.name}" (${report.board.id})`);
  console.log(
    `  elements: ${counts.socket} received, ${counts.database} stored, board says ${counts.stored}` +
      (report.chunks ? ` (opened in ${report.chunks + 1} parts)` : ""),
  );
  if (!report.countOk)
    console.log("  ! the count kept on the board does not match the real number");
  if (diff.missingInSocket.length)
    console.log(`  ! not received: ${diff.missingInSocket.slice(0, 10).join(", ")}`);
  if (diff.missingInDb.length)
    console.log(`  ! received but not stored: ${diff.missingInDb.slice(0, 10).join(", ")}`);
  for (const item of diff.different.slice(0, 10))
    console.log(`  ! ${item.id} differs in: ${item.fields.join(", ")}`);
  if (diff.duplicates.length)
    console.log(`  ! sent twice: ${diff.duplicates.slice(0, 10).join(", ")}`);
  if (diff.orderMismatch) console.log("  ! not in drawing order");
  console.log(
    report.ok ? "OK - what people receive is exactly what is stored." : "DIFFERENCES FOUND.",
  );
  process.exitCode = report.ok ? 0 : 1;
} catch (error) {
  console.error(`Could not check the board: ${error.message}`);
  process.exitCode = 2;
} finally {
  await mongoose.disconnect();
}
