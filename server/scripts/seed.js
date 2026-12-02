/* eslint-disable no-console -- a command-line tool exists to print its result */
// Usage:  npm run seed
//
// Fills the database named by MONGODB_URI (server/.env) with demo people and a ready-made board for
// repeatable demos (PRD M16, S16.5). Safe to run again: it resets only the three demo accounts and
// their board. Refuses to run when NODE_ENV is "production".
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { loadEnv } from "../src/config/env.js";
import { initModels } from "../src/models/index.js";
import { seedDemo } from "../src/tools/seedDemo.js";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed demo data into a production environment.");
  process.exit(2);
}

try {
  const env = loadEnv();
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 });
  await initModels();
  const result = await seedDemo({ bcryptCost: env.BCRYPT_COST });

  console.log(`Demo data ready in database "${mongoose.connection.name}".\n`);
  console.log("Accounts (all use the same password):");
  for (const person of result.people) {
    console.log(`  ${person.role.padEnd(6)} ${person.email}`);
  }
  console.log(`  password: ${result.password}\n`);
  console.log(`Board "${result.board.name}" with ${result.elements} elements`);
  console.log(`  http://localhost:5173/board/${result.board.id}`);
  console.log(`Invites for a live demo (never expire):`);
  console.log(`  editor  http://localhost:5173/join/${result.invites.editor}`);
  console.log(`  viewer  http://localhost:5173/join/${result.invites.viewer}`);
  await mongoose.disconnect();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
