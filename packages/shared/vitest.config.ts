import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/index.ts"],
      // Both apps lean on this package, so a test runs each of its functions (CONSTRAINTS.md).
      thresholds: { functions: 100 },
    },
  },
})
