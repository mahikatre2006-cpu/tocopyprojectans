import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

// Dev tool (PRD M14-03): is any secret sitting where it should not be? There is no git history to
// scan yet, so this checks the files themselves. It looks for
//   1. the REAL secret values from server/.env (found anywhere else = leaked), and
//   2. things that look like credentials (private keys, cloud keys, a connection string with a
//      password, a long hard-coded "password = ..." in code).
// It never prints a secret, only "which rule, which file, which line". The command line wrapper is
// scripts/scan-secrets.js.

const SKIP_DIRS = new Set(["node_modules", ".git", ".claude", "coverage"]);
const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|zip|gz|map)$/i;
const MAX_BYTES = 3 * 1024 * 1024;
// This tool's own test, which is full of deliberately fake secrets.
const SKIP_FILES = new Set(["server/test/secretScan.test.js"]);

/** Looks-like-a-credential rules. `testsToo: false` skips test files (they hold fake passwords). */
export const PATTERNS = [
  { rule: "private key", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, testsToo: true },
  { rule: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/, testsToo: true },
  { rule: "GitHub token", regex: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, testsToo: true },
  { rule: "Slack token", regex: /\bxox[abprs]-[A-Za-z0-9-]{10,}/, testsToo: true },
  {
    rule: "connection string with a password",
    // user:password@host where the password is not an obvious placeholder
    regex:
      /mongodb(?:\+srv)?:\/\/[^:\s/@]+:(?!<|\$\{|%|password|xxx|\*|placeholder|your)[^@\s]{6,}@/i,
    testsToo: true,
  },
  {
    rule: "signed token (JWT)",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
    testsToo: false,
  },
  {
    rule: "hard-coded secret",
    regex: /\b(?:secret|password|api[_-]?key|token)\b["']?\s*[:=]\s*["'][^"'\s${}]{16,}["']/i,
    testsToo: false,
  },
];

const isTestFile = (path) =>
  /(^|[\\/])(test|tests|__tests__)[\\/]|\.test\.[cm]?[jt]sx?$/.test(path);

/** Names of settings whose values are secrets, in a .env file. */
const SECRET_KEY = /SECRET|PASSWORD|TOKEN|KEY|URI|URL/i;

/** The secret values in a .env file's text (min 8 characters) plus the password inside a URI. */
export function secretValuesFrom(envText) {
  const values = new Set();
  for (const line of envText.split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || !SECRET_KEY.test(match[1])) continue;
    const value = match[2].replace(/^["']|["']$/g, "");
    if (value.length >= 8 && !/^https?:\/\/localhost/.test(value)) values.add(value);
    const password = /^[a-z+]+:\/\/[^:/@]+:([^@]+)@/i.exec(value);
    if (password && password[1].length >= 6) values.add(decodeURIComponent(password[1]));
  }
  return [...values];
}

/** Every file under `root` worth reading (not dependencies, not binaries, not real .env files). */
export function listFiles(root) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path);
      } else if (!BINARY.test(entry.name) && statSync(path).size <= MAX_BYTES) {
        files.push(path);
      }
    }
  };
  walk(root);
  return files;
}

/** True for .env, .env.local ...: the files that are SUPPOSED to hold secrets (and are git-ignored). */
export const isRealEnvFile = (path) => /(^|[\\/])\.env(\.(?!example$)[^\\/]+)?$/.test(path);

/**
 * Scan `root`. `secrets` are the real values to look for. Returns [{ rule, file, line }].
 * Real .env files are skipped - they are where secrets belong - but must be git-ignored (see
 * checkIgnored below).
 */
export function scanTree(root, secrets = []) {
  const findings = [];
  for (const path of listFiles(root)) {
    if (isRealEnvFile(path)) continue;
    const file = relative(root, path).split(sep).join("/");
    if (SKIP_FILES.has(file)) continue;
    const lines = readFileSync(path, "utf8").split(/\r?\n/);
    const inTests = isTestFile(file);
    lines.forEach((text, index) => {
      const line = index + 1;
      if (secrets.some((secret) => text.includes(secret))) {
        findings.push({ rule: "a real secret from .env", file, line });
      }
      for (const { rule, regex, testsToo } of PATTERNS) {
        if ((testsToo || !inTests) && regex.test(text)) findings.push({ rule, file, line });
      }
    });
  }
  return findings;
}

/** Does .gitignore keep real .env files out of the repository? Returns a list of problems. */
export function checkIgnored(gitignoreText) {
  const lines = gitignoreText.split(/\r?\n/).map((line) => line.trim());
  const problems = [];
  if (!lines.includes(".env")) problems.push(".gitignore does not ignore .env");
  if (!lines.includes(".env.*")) problems.push(".gitignore does not ignore .env.*");
  if (!lines.includes("!.env.example")) problems.push(".gitignore does not keep .env.example");
  return problems;
}
