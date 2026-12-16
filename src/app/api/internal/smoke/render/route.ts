import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { isRunner } from "../authorize";

export const maxDuration = 60;

/** TEMPORARY smoke test: renders page 1 of a scanned PDF held in private storage. */
export async function POST(request: Request) {
  if (!isRunner(request)) return new Response(null, { status: 401 });
  const started = performance.now();
  const { data: file, error } = await createAdminSupabase().storage.from("documents").download("smoke/scan.pdf");
  if (error) return Response.json({ stage: "download" }, { status: 500 });
  const downloaded = performance.now();

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const root = path.join(process.cwd(), "node_modules/pdfjs-dist");
  const asset = (name: string) => `${pathToFileURL(path.join(root, name)).href}/`;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    standardFontDataUrl: asset("standard_fonts"), cMapUrl: asset("cmaps"), wasmUrl: asset("wasm"), cMapPacked: true,
  });
  const document = await task.promise;
  const page = await document.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas: canvas as never, viewport }).promise;
  const png = canvas.toBuffer("image/png");
  const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i]! < 128) ink += 1;
  await task.destroy();

  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "X-Smoke": JSON.stringify({
        pages: document.numPages, width: canvas.width, height: canvas.height, inkShare: +(ink / (data.length / 4)).toFixed(4),
        downloadMs: Math.round(downloaded - started), renderMs: Math.round(performance.now() - downloaded),
        rssMb: Math.round(process.memoryUsage().rss / 1048576), node: process.version, platform: `${process.platform}-${process.arch}`,
        region: process.env.VERCEL_REGION ?? "local", sha256: createHash("sha256").update(png).digest("hex").slice(0, 16),
      }),
    },
  });
}
