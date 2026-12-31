import { defineConfig } from "oxlint";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";

export default defineConfig({
  extends: [core, antiSlop],
  // shadcn components are generated; change them with the shadcn CLI.
  ignorePatterns: [...(core.ignorePatterns ?? []), "src/components/ui/**"],
});
