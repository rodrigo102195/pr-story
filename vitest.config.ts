import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/setup/build-player.ts"],
    environment: "node",
    testTimeout: 20_000,
  },
});
