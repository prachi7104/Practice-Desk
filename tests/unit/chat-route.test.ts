import type { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { notFound } from "@/lib/http/errors";
import { GET, POST } from "@/app/api/workspaces/[workspaceId]/chat/route";

const calls = vi.hoisted(() => ({
  requireWorkspace: vi.fn(), requireDocument: vi.fn(), history: vi.fn(), runChat: vi.fn(), forQuestion: vi.fn(),
}));
vi.mock("@/lib/auth/guards", () => ({ requireWorkspace: calls.requireWorkspace, requireDocument: calls.requireDocument }));
vi.mock("@/lib/chat/mutations", () => ({ chatStore: () => ({ history: calls.history, forQuestion: calls.forQuestion }) }));
vi.mock("@/lib/answers/provider", () => ({ answerProvider: () => ({ model: "configured-test-model", generate: vi.fn() }) }));
vi.mock("@/lib/chat/workflow", () => ({ runChat: calls.runChat }));

const workspaceId = "b0ced1ba-bea1-43bf-9df2-7633d98fd1f5";
const documentId = "3944a91e-31a9-4844-a01e-eb539eeb7143";
const params = { params: Promise.resolve({ workspaceId }) };

function request(body?: unknown) {
  return new Request("http://localhost/api/workspaces/client/chat", {
    method: body ? "POST" : "GET",
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: {
      "content-type": "application/json", host: "localhost", origin: "http://localhost",
    } }),
  }) as NextRequest;
}

beforeEach(() => {
  vi.resetAllMocks();
  calls.requireWorkspace.mockResolvedValue({ userId: "user", firm: { id: "firm" }, workspace: { id: workspaceId } });
  calls.requireDocument.mockResolvedValue({ workspace: { id: workspaceId } });
  calls.history.mockResolvedValue([]);
  calls.runChat.mockResolvedValue({ question: "Who supplied this?" });
});

it("guards each workspace route before accessing its data", async () => {
  calls.requireWorkspace.mockRejectedValue(notFound());
  expect((await GET(request(), params)).status).toBe(404);
  expect((await POST(request({ question: "Who supplied this?" }), params)).status).toBe(404);
  expect(calls.history).not.toHaveBeenCalled();
  expect(calls.runChat).not.toHaveBeenCalled();
});

it("rejects an authorized document in another workspace", async () => {
  calls.requireDocument.mockResolvedValue({ workspace: { id: "different-workspace" } });
  const response = await POST(request({ question: "Who supplied this?", documentId }), params);
  expect(response.status).toBe(404);
  expect(calls.requireDocument).toHaveBeenCalledWith(documentId);
  expect(calls.runChat).not.toHaveBeenCalled();
});

it("rejects forged identity, writes only through POST, and prevents shared HTTP caching", async () => {
  expect((await POST(request({ question: "A question", actor: "somebody-else" }), params)).status).toBe(400);
  const response = await GET(request(), params);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ messages: [] });
  expect(calls.runChat).not.toHaveBeenCalled();
  const asked = await POST(request({ question: "Who supplied this?", documentId }), params);
  expect(asked.status).toBe(201);
  expect(calls.forQuestion).toHaveBeenCalledWith("Who supplied this?", documentId, "configured-test-model");
});

it("returns a conflict when the index changed before persistence", async () => {
  calls.runChat.mockResolvedValue(null);
  const response = await POST(request({ question: "Who supplied this?" }), params);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: { code: "index_changed" } });
});
