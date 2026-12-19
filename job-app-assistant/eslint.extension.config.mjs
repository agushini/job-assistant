// Lints chrome-extension/. It lives here, not in that folder, because Chrome loads the whole unpacked
// folder: giving the extension its own node_modules would ship them. Run via `npm run lint:extension`.
import js from "@eslint/js";
import globals from "globals";
import { defineConfig } from "eslint/config";

export default defineConfig([
  {
    files: ["chrome-extension/**/*.js"],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: "latest",
      // Classic scripts, not ES modules: the manifest loads them without "type": "module"
      sourceType: "script",
      globals: { ...globals.webextensions },
    },
  },
  {
    files: ["chrome-extension/background.js"],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ["chrome-extension/content.js"],
    languageOptions: { globals: globals.browser },
  },
]);
