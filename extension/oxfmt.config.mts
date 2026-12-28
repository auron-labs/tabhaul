import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  // tombi formats TOML and sort-package-json orders package.json.
  // release-please rewrites manifest.json with JSON.stringify on each release PR.
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    "**/*.toml",
    "manifest.json",
  ],
  sortPackageJson: false,
});
