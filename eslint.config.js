import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/coverage/**",
      "e2e/results/**",
    ],
  },

  js.configs.recommended,

  {
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },

  // Node: server, shared, root config files
  {
    files: ["server/**/*.js", "shared/**/*.js", "*.js"],
    languageOptions: { globals: globals.node },
  },
  // The server entry point is allowed to print fatal startup errors.
  { files: ["server/src/index.js"], rules: { "no-console": "off" } },

  // Browser: React client
  {
    files: ["client/**/*.{js,jsx}"],
    languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { react, "react-hooks": reactHooks },
    settings: { react: { version: "detect" } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs["jsx-runtime"].rules,
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react/prop-types": "off",
    },
  },
  // End-to-end tests run in Node, but pass small functions to the browser (`page.evaluate`)
  { files: ["e2e/**/*.js"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  // Vite config runs in Node
  { files: ["client/vite.config.js"], languageOptions: { globals: globals.node } },

  prettier,
];
