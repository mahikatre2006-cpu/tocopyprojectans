import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Loads server/.env so integration tests can find MONGODB_TEST_URI (never MONGODB_URI).
    setupFiles: ["./test/setup.js"],
    testTimeout: 20_000,
    // Connecting to Atlas and building indexes can take a few seconds on a cold connection.
    hookTimeout: 40_000,
    // The integration test files all empty the same test database, so they must not overlap.
    fileParallelism: false,
    // `npm run test:coverage` (PRD M15-06): services and middleware must be at least 70 % covered.
    coverage: {
      provider: "v8",
      include: ["src/services/**/*.js", "src/middleware/**/*.js"],
      reporter: ["text-summary", "text"],
      thresholds: { lines: 70, statements: 70, functions: 70, branches: 70 },
    },
  },
});
