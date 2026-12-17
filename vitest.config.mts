import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
// `server-only` throws outside a React Server build, so tests swap it for an empty module.
const resolve = { alias: { "@": at("./src"), "server-only": at("./tests/empty.ts") } };

export default defineConfig({
  test: {
    projects: [
      { resolve, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      // Needs the fixtures (FIXTURES_DIR), and for the live run a deployment (APP_URL). See evaluation/README.md.
      { resolve, test: { name: "eval", include: ["evaluation/**/*.test.ts"], globalSetup: "evaluation/setup.ts", testTimeout: 1_800_000 } },
      {
        resolve,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: "tests/integration/global-setup.ts",
          testTimeout: 60_000,
          hookTimeout: 180_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
