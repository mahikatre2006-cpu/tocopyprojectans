import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  test: {
    // `npm run test:coverage` (PRD M15-06): the non-UI code (.js files: lib, canvas engine, tools,
    // sync, history, export, stores) must be at least 70 % covered. Components (.jsx) are covered
    // by the accessibility tests and the end-to-end tests instead.
    coverage: {
      provider: "v8",
      include: ["src/**/*.js"],
      reporter: ["text-summary", "text"],
      thresholds: { lines: 70, statements: 70, functions: 70, branches: 70 },
    },
  },
});
