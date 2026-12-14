import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({ storage: { from: (bucket: string) => ({ list: (prefix: string, options: unknown) => mocks.list(bucket, prefix, options) }) } })),
}));
import {
  deleteStorageObjects,
  isDeleteOnErasureStorageRef,
  listUserScopedStorageRefs,
  parseStorageObjectRef,
} from "@/lib/storage-deletion";

describe("storage deletion classification", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("parses protected proxy URLs without confusing retention with erasure", () => {
    const paymentProof = parseStorageObjectRef(
      "/api/image-proxy?bucket=payment-proofs&path=payments%2Fuser-1%2Fproof.webp",
    );
    expect(paymentProof).toEqual({
      bucket: "payment-proofs",
      path: "payments/user-1/proof.webp",
    });
    expect(isDeleteOnErasureStorageRef(paymentProof!)).toBe(false);
  });

  it("fails closed for payment proofs even in a mixed erasure batch", async () => {
    await expect(deleteStorageObjects([
      { bucket: "profile-photos", path: "user/photo.webp" },
      { bucket: "payment-proofs", path: "payments/user/order/proof.webp" },
    ])).rejects.toThrow("payment_proof_retention_review_required");
  });

  it("classifies user profile/general assets as delete-on-erasure", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");

    const profilePhoto = parseStorageObjectRef(
      "https://project.supabase.co/storage/v1/object/public/profile-photos/user-1/photo.webp",
    );
    const generalAsset = parseStorageObjectRef(
      "/api/image-proxy?bucket=general&path=user-1%2Ffile.webp",
    );
    expect(profilePhoto).toEqual({ bucket: "profile-photos", path: "user-1/photo.webp" });
    expect(generalAsset).toEqual({ bucket: "general", path: "user-1/file.webp" });
    expect(isDeleteOnErasureStorageRef(profilePhoto!)).toBe(true);
    expect(isDeleteOnErasureStorageRef(generalAsset!)).toBe(true);
  });

  it("rejects unknown buckets, foreign origins and path traversal", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");

    expect(parseStorageObjectRef("/api/image-proxy?bucket=unknown&path=user/file.webp")).toBeNull();
    expect(parseStorageObjectRef("/api/image-proxy?bucket=payment-proofs&path=../secret.webp")).toBeNull();
    expect(parseStorageObjectRef("https://evil.example/api/image-proxy?bucket=payment-proofs&path=payments/user-1/proof.webp")).toBeNull();
    expect(parseStorageObjectRef("https://other.supabase.co/storage/v1/object/public/payment-proofs/payments/user-1/proof.webp")).toBeNull();
  });
});

describe("storage erasure enumeration", () => {
  beforeEach(() => {
    mocks.list.mockReset();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns every page for both personal buckets, without listing legal proofs", async () => {
    mocks.list.mockImplementation(async (bucket: string, _prefix: string, options: { offset: number }) => ({
      data: bucket === "general"
        ? options.offset === 0
          ? Array.from({ length: 100 }, (_, i) => ({ name: `file-${i}.webp` }))
          : [{ name: "last.webp" }]
        : [{ name: "photo.webp" }],
      error: null,
    }));
    const refs = await listUserScopedStorageRefs("user-1");
    expect(refs).toHaveLength(102);
    expect(refs).toContainEqual({ bucket: "general", path: "user-1/last.webp" });
    expect(refs).toContainEqual({ bucket: "profile-photos", path: "user-1/photo.webp" });
    expect(mocks.list.mock.calls.every(([bucket]) => bucket !== "payment-proofs")).toBe(true);
  });

  it.each(["general", "profile-photos"])("rejects an incomplete listing in %s", async fullBucket => {
    mocks.list.mockImplementation(async (bucket: string, _prefix: string, options: { offset: number }) => ({
      data: bucket === fullBucket ? Array.from({ length: 100 }, (_, i) => ({ name: `file-${options.offset + i}.webp` })) : [],
      error: null,
    }));
    await expect(listUserScopedStorageRefs("user-1")).rejects.toThrow(`storage_list_incomplete:${fullBucket}`);
    expect(mocks.list.mock.calls.filter(([bucket]) => bucket === fullBucket)).toHaveLength(100);
  });
});
