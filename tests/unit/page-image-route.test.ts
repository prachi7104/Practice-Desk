import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { notFound } from "@/lib/http/errors";
import { GET } from "@/app/api/documents/[documentId]/pages/[page]/image/route";

const calls = vi.hoisted(() => ({ requireDocument: vi.fn(), drawPage: vi.fn(), getGeneration: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requireDocument: calls.requireDocument }));
vi.mock("@/lib/documents/page-image", () => ({ drawPage: calls.drawPage }));
vi.mock("@/lib/documents/queries", () => ({ getGeneration: calls.getGeneration }));

const documentId = "5b2b8a1e-4d8e-4c7b-9a65-0f9a3d2c1b10";
const get = (query = "") => GET(new NextRequest(`http://localhost/api/documents/${documentId}/pages/1/image${query}`),
  { params: Promise.resolve({ documentId, page: "1" }) });

beforeEach(() => {
  vi.resetAllMocks();
  calls.requireDocument.mockResolvedValue({ userId: "user", documentId });
  calls.drawPage.mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff]));
  calls.getGeneration.mockResolvedValue(2);
});

it("is never stored by the browser, so each visit is authorised again", async () => {
  const response = await get("?v=2");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("vary")).toBe("Cookie");
});

it("checks access before drawing, and refuses a superseded reading", async () => {
  calls.requireDocument.mockRejectedValue(notFound());
  expect((await get()).status).toBe(404);
  expect(calls.drawPage).not.toHaveBeenCalled();
  calls.requireDocument.mockResolvedValue({ userId: "user", documentId });
  expect((await get("?v=1")).status).toBe(404);
  expect(calls.drawPage).not.toHaveBeenCalled();
});
