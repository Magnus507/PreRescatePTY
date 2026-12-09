import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listUsers: vi.fn(),
  deleteUser: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    auth: { admin: { listUsers: mocks.listUsers, deleteUser: mocks.deleteUser } },
  })),
}));

import { eraseMatchingSupabaseAuthIdentity } from "@/lib/privacy/supabase-auth-erasure";

describe("eraseMatchingSupabaseAuthIdentity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role");
    mocks.listUsers.mockResolvedValue({ data: { users: [] }, error: null });
    mocks.deleteUser.mockResolvedValue({ data: {}, error: null });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("deletes exactly one normalized email match", async () => {
    mocks.listUsers.mockResolvedValue({
      data: { users: [{ id: "auth-1", email: " USER@Example.COM " }] },
      error: null,
    });
    await expect(eraseMatchingSupabaseAuthIdentity("user@example.com")).resolves.toEqual({ matched: true, deleted: true });
    expect(mocks.deleteUser).toHaveBeenCalledWith("auth-1");
  });

  it("does nothing when no parallel identity exists", async () => {
    await expect(eraseMatchingSupabaseAuthIdentity("user@example.com")).resolves.toEqual({ matched: false, deleted: false });
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("fails closed on ambiguous matches", async () => {
    mocks.listUsers.mockResolvedValue({
      data: { users: [{ id: "auth-1", email: "user@example.com" }, { id: "auth-2", email: "USER@example.com" }] },
      error: null,
    });
    await expect(eraseMatchingSupabaseAuthIdentity("user@example.com")).rejects.toThrow("supabase_auth_identity_ambiguous");
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("finds an identity on a later page and deletes it only after enumeration completes", async () => {
    const unrelated = Array.from({ length: 100 }, (_, i) => ({ id: `other-${i}`, email: `other-${i}@example.com` }));
    mocks.listUsers.mockResolvedValueOnce({ data: { users: unrelated }, error: null });
    mocks.listUsers.mockResolvedValueOnce({ data: { users: [{ id: "later", email: "user@example.com" }] }, error: null });
    await expect(eraseMatchingSupabaseAuthIdentity("user@example.com")).resolves.toEqual({ matched: true, deleted: true });
    expect(mocks.listUsers).toHaveBeenNthCalledWith(2, { page: 2, perPage: 100 });
    expect(mocks.deleteUser).toHaveBeenCalledExactlyOnceWith("later");
  });

  it.each([false, true])("fails closed on pagination exhaustion (early match: %s)", async earlyMatch => {
    mocks.listUsers.mockImplementation(async ({ page }: { page: number }) => ({
      data: { users: Array.from({ length: 100 }, (_, i) => ({
        id: `${page}-${i}`,
        email: earlyMatch && page === 1 && i === 0 ? "user@example.com" : `other-${page}-${i}@example.com`,
      })) },
      error: null,
    }));
    await expect(eraseMatchingSupabaseAuthIdentity("user@example.com")).rejects.toThrow("supabase_auth_list_incomplete");
    expect(mocks.listUsers).toHaveBeenCalledTimes(100);
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("fails closed when list or delete is unavailable", async () => {
    mocks.listUsers.mockResolvedValueOnce({ data: { users: [] }, error: new Error("offline") });
    await expect(eraseMatchingSupabaseAuthIdentity("user@example.com")).rejects.toThrow("supabase_auth_list_failed");

    mocks.listUsers.mockResolvedValueOnce({ data: { users: [{ id: "auth-1", email: "user@example.com" }] }, error: null });
    mocks.deleteUser.mockResolvedValueOnce({ data: null, error: new Error("offline") });
    await expect(eraseMatchingSupabaseAuthIdentity("user@example.com")).rejects.toThrow("supabase_auth_delete_failed");
  });
});
