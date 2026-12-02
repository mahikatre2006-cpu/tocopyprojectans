/* eslint-disable no-console -- a command-line tool exists to print its result */
// Usage:  npm run scan:secrets
//
// Looks for leaked secrets in the project files and in the built client (client/dist, if it has
// been built). Exit code 0 = clean, 1 = something found. Never prints a secret value.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkIgnored, scanTree, secretValuesFrom } from "../src/tools/secretScan.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const envPath = fileURLToPath(new URL("../.env", import.meta.url));

const secrets = existsSync(envPath) ? secretValuesFrom(readFileSync(envPath, "utf8")) : [];
console.log(
  `Looking for ${secrets.length} real secret value(s) from server/.env, plus credential patterns.`,
);

const problems = checkIgnored(readFileSync(`${root}.gitignore`, "utf8"));
const findings = scanTree(root, secrets);

const dist = `${root}client/dist`;
console.log(
  existsSync(dist)
    ? "Built client found: it is included in the scan."
    : "No client build found (run npm run build to include it).",
);

for (const problem of problems) console.log(`  ! ${problem}`);
for (const { rule, file, line } of findings) console.log(`  ! ${rule}: ${file}:${line}`);

if (problems.length || findings.length) {
  console.log("Not clean.");
  process.exit(1);
}
console.log("Clean.");
