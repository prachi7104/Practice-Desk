import type { NextConfig } from "next";

// Cache Components is left off on purpose: without it, anything that reads cookies renders per
// request, so there is no shared cache that one user's data could leak through.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Native or worker-loading packages must be required at runtime, not bundled.
  serverExternalPackages: ["@napi-rs/canvas", "pdfjs-dist"],
  // Files PDF.js opens at runtime, which build tracing cannot see. Every route that can start the worker, or
  // draws a page, needs them. tests/unit/tracing.test.ts checks that none is missing.
  outputFileTracingIncludes: Object.fromEntries(
    ["/api/internal/jobs/run", "/api/workspaces/*/uploads/finalize", "/api/workspaces/*/uploads/cancel", "/api/documents/*/retry", "/api/documents/*/pages/*/image"].map((route) => [
      route, ["./node_modules/pdfjs-dist/{legacy/build/pdf.worker.mjs,standard_fonts/**,cmaps/**,wasm/**}", "./node_modules/@napi-rs/canvas*/**"],
    ]),
  ),
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          // The content security policy is per request, so it is set in src/proxy.ts.
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
