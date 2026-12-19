import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/unit/**/*.spec.js"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["src/math.js", "src/timeSeries.js"],
      exclude: ["**/*.spec.js", "node_modules/**"],
      // Run with: npx vitest run --coverage (requires @vitest/coverage-v8)
      // thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 }
    },
  },
});
