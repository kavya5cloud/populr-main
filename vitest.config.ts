import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    // Match Next's "@/*" → project-root path alias so lib modules import cleanly in tests.
    alias: {
      "@": path.resolve(__dirname),
      // Next's compiler turns this import into a real font at build time; outside it there is none.
      "next/font/google": path.resolve(__dirname, "tests/stubs/font.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
  },
});
