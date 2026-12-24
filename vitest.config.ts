import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const source = (path: string): string => resolve(import.meta.dirname, path);

export default defineConfig({
  resolve: {
    alias: {
      "@twiggy/server/app": source("apps/server/src/app.ts"),
      "@twiggy/shared": source("packages/shared/src/index.ts"),
      "@twiggy/db": source("packages/db/src/index.ts"),
      "@twiggy/mcp": source("packages/mcp/src/index.ts"),
      "@twiggy/agent": source("packages/agent/src/index.ts")
    }
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: { WEATHER_ENABLED: "false" },
    testTimeout: 20000
  }
});
