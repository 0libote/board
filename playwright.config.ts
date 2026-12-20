import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const baseURL = "http://127.0.0.1:31892";

export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  use: {
    baseURL,
    launchOptions: {
      executablePath:
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    },
  },
  webServer: {
    command: `set -eu
      DATA_DIR=$(mktemp -d)
      trap 'rm -rf "$DATA_DIR"' EXIT
      trap 'exit 0' TERM INT
      export DATA_DIR BOARD_PUBLIC_URL=https://board.test HOST=127.0.0.1 PORT=31892
      target/debug/board`,
    url: baseURL + "/health",
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
