import type { NextConfig } from "next";

// Cache Components is left off on purpose: without it, anything that reads cookies renders per
// request, so there is no shared cache that one user's data could leak through.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Native or worker-loading packages must be required at runtime, not bundled.
  serverExternalPackages: ["@napi-rs/canvas", "pdfjs-dist"],
  // TEMPORARY smoke test: files PDF.js opens at runtime, which tracing cannot see.
  outputFileTracingIncludes: {
    "/api/internal/smoke/render": ["./node_modules/pdfjs-dist/{legacy/build/pdf.worker.mjs,standard_fonts/**,cmaps/**,wasm/**}", "./node_modules/@napi-rs/canvas*/**"],
  },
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
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
