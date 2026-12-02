import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkIgnored, scanTree, secretValuesFrom } from "../src/tools/secretScan.js";

let dir;
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function project(files) {
  dir = mkdtempSync(join(tmpdir(), "scan-"));
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
  }
  return dir;
}

describe("secretValuesFrom", () => {
  it("takes secret-looking settings and the password inside a connection string", () => {
    const values = secretValuesFrom(
      [
        "PORT=4000",
        "JWT_ACCESS_SECRET=abcdefghijklmnop",
        "MONGODB_URI=mongodb+srv://bob:p%40ssw0rd99@cluster.example.net/db",
        "CLIENT_ORIGIN=http://localhost:5173",
        "SHORT_TOKEN=abc",
      ].join("\n"),
    );
    expect(values).toContain("abcdefghijklmnop");
    expect(values).toContain("p@ssw0rd99");
    expect(values.some((value) => value.includes("localhost"))).toBe(false);
    expect(values).not.toContain("abc");
  });
});

describe("scanTree", () => {
  it("finds a real secret copied into code, and says where without repeating it", () => {
    const root = project({ "src/a.js": 'const x = "abcdefghijklmnop";\n' });
    const found = scanTree(root, ["abcdefghijklmnop"]);
    expect(found).toEqual([{ rule: "a real secret from .env", file: "src/a.js", line: 1 }]);
  });

  it("ignores real .env files but still reads .env.example", () => {
    const root = project({
      "server/.env": "JWT_ACCESS_SECRET=abcdefghijklmnop\n",
      "server/.env.example": "JWT_ACCESS_SECRET=abcdefghijklmnop\n",
    });
    const files = scanTree(root, ["abcdefghijklmnop"]).map((finding) => finding.file);
    expect(files).toEqual(["server/.env.example"]);
  });

  it("skips node_modules", () => {
    const root = project({ "node_modules/x/index.js": "// -----BEGIN RSA PRIVATE KEY-----\n" });
    expect(scanTree(root)).toEqual([]);
  });

  it.each([
    ["private key", "-----BEGIN PRIVATE KEY-----"],
    ["AWS access key", "key = AKIAABCDEFGHIJKLMNOP"],
    ["connection string with a password", "mongodb+srv://bob:hunter2hunter@cluster0.example.net/x"],
    ["hard-coded secret", 'const password = "correct-horse-battery-staple";'],
  ])("recognises a %s", (rule, text) => {
    const root = project({ "src/b.js": `${text}\n` });
    expect(scanTree(root).map((finding) => finding.rule)).toContain(rule);
  });

  it("accepts placeholders and variables", () => {
    const root = project({
      "src/c.js": [
        "mongodb+srv://user:<password>@cluster.example.net/db",
        "mongodb+srv://user:${PASSWORD}@cluster.example.net/db",
        "const password = process.env.PASSWORD;",
        'const secret = "";',
      ].join("\n"),
    });
    expect(scanTree(root)).toEqual([]);
  });

  it("lets test files hold fake passwords, but not private keys", () => {
    const root = project({
      "server/test/x.test.js": 'const password = "Correct-Horse-Battery-9";\n',
      "server/test/y.test.js": "-----BEGIN PRIVATE KEY-----\n",
    });
    expect(scanTree(root).map((finding) => finding.file)).toEqual(["server/test/y.test.js"]);
  });
});

describe("checkIgnored", () => {
  it("passes a correct .gitignore and names what is missing otherwise", () => {
    expect(checkIgnored(".env\n.env.*\n!.env.example\n")).toEqual([]);
    expect(checkIgnored("node_modules/\n")).toHaveLength(3);
  });
});
