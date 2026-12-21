import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/tests/unit/**/*.test.ts"],
    testTimeout: 30000,
  },
  resolve: { alias: { "@": import.meta.dirname + "/src" } },
});
