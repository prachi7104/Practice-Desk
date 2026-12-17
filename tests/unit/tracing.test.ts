import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import config from "../../next.config";

// PDF.js loads its worker, fonts and the canvas library at runtime, where build tracing cannot see them. A route
// that can run the worker or draw a page without these files works locally and fails only once deployed.
const NEEDS_PDF = /from "@\/lib\/processing\/worker"|from "@\/lib\/documents\/page-image"/;

it("every route that reads or draws a PDF ships PDF.js's runtime files", () => {
  const routes = (readdirSync("src/app", { recursive: true }) as string[]).filter((file) => file.endsWith("route.ts") && NEEDS_PDF.test(readFileSync(path.join("src/app", file), "utf8")));
  const patterns = Object.keys(config.outputFileTracingIncludes ?? {});
  const asPath = (file: string) => `/${path.dirname(file).replaceAll("\\", "/")}`.replace(/\/\([^)]+\)/g, "").replace(/\[[^\]]+\]/g, "*");
  expect(routes.length).toBeGreaterThanOrEqual(5);
  for (const file of routes) expect(patterns, file).toContain(asPath(file));
  for (const files of Object.values(config.outputFileTracingIncludes ?? {})) expect(files.join()).toMatch(/pdf\.worker\.mjs.*standard_fonts.*cmaps.*napi-rs\/canvas/);
});
