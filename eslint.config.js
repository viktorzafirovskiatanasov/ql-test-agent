import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/**", "workspaces/**", "output/**", "data/**", "demo-saved/**", "app/dist/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // Electron main/preload: CommonJS with Node globals.
  {
    files: ["app/*.cjs", "tools/*.cjs"],
    languageOptions: { sourceType: "commonjs", globals: globals.node },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  // Renderer: plain browser script; qlApp comes from the preload bridge.
  {
    files: ["app/renderer/*.js"],
    languageOptions: { sourceType: "script", globals: { ...globals.browser, qlApp: "readonly" } },
  },
);
