import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPracticeOverview } from "@/lib/documents/overview";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: vi.fn(async () => ({ from })) }));

const firm = "firm-one";
const user = "viewer";
const assigned = [{ id: "client-a", name: "Assigned client" }, { id: "client-b", name: "Empty assigned client" }];

function mockProfile() {
  return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(async () => ({ data: { display_name: "Ada Example" }, error: null })) };
}

function mockDocuments(data: { id: string; workspace_id: string; status: string; review_count: number }[]) {
  return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn(async () => ({ data, error: null })) };
}

beforeEach(() => from.mockReset());

describe("practice overview counts", () => {
  it("queries only authorized workspace IDs with the caller's client and gives empty assigned clients zero", async () => {
    const profile = mockProfile();
    const documents = mockDocuments([{ id: "one", workspace_id: "client-a", status: "ready", review_count: 2 }]);
    from.mockImplementation((table: string) => table === "profiles" ? profile : documents);

    const overview = await getPracticeOverview(firm, user, assigned);

    expect(overview.firstName).toBe("Ada");
    expect(overview.summary).toMatchObject({ total: 1, ready: 1, review: 1, readyPercent: 100 });
    expect(overview.clients.map(({ count }) => count)).toEqual([1, 0]);
    expect(profile.eq).toHaveBeenCalledWith("id", user);
    expect(documents.eq).toHaveBeenCalledWith("firm_id", firm);
    expect(documents.in).toHaveBeenCalledWith("workspace_id", ["client-a", "client-b"]);
    expect(documents.select).toHaveBeenCalledWith("id, workspace_id, status, review_count");
  });

  it("does not query document statistics for a person with no accessible workspaces", async () => {
    from.mockReturnValue(mockProfile());

    const overview = await getPracticeOverview(firm, user, []);

    expect(overview.summary).toMatchObject({ total: 0, readyPercent: 0 });
    expect(overview.clients).toEqual([]);
    expect(from).toHaveBeenCalledExactlyOnceWith("profiles");
  });
});
