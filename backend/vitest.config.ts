import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    // The DB tests of every module share one TEST_DATABASE_URL and each runs migrate.rollback/latest, so they must not overlap.
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});
