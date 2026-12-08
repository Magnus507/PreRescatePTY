import { describe, expect, it, vi } from "vitest";
import { ensureRestoreBucketPrivacy } from "../../scripts/dr/restore-bucket-privacy.mjs";

function fixture(name: string, recordedPublic: boolean, actualPublic: boolean, hasObjects = false) {
  const bucket = { name, public: recordedPublic, fileSizeLimit: null, allowedMimeTypes: null };
  const storage = {
    from: vi.fn(() => ({ list: vi.fn().mockResolvedValue({ data: hasObjects ? [{ name: "synthetic" }] : [], error: null }) })),
    createBucket: vi.fn().mockResolvedValue({ error: null }),
    updateBucket: vi.fn().mockResolvedValue({ error: null }),
    getBucket: vi.fn().mockResolvedValue({ data: { public: actualPublic }, error: null }),
  };
  return { bucket, storage };
}

describe("DR restore bucket privacy", () => {
  it.each(["profile-photos", "payment-proofs"])("never creates historical %s backups as public", async name => {
    const { storage, bucket } = fixture(name, true, false);
    await ensureRestoreBucketPrivacy(storage, bucket, null, false);
    expect(storage.createBucket).toHaveBeenCalledWith(name, expect.objectContaining({ public: false }));
  });
  it("closes an existing public sensitive bucket before object restore", async () => {
    const { storage, bucket } = fixture("profile-photos", true, false);
    await ensureRestoreBucketPrivacy(storage, bucket, { public: true }, false);
    expect(storage.updateBucket).toHaveBeenCalledWith(bucket.name, expect.objectContaining({ public: false }));
  });
  it("preserves the catalog public setting", async () => {
    const { storage, bucket } = fixture("general", true, true);
    await ensureRestoreBucketPrivacy(storage, bucket, { public: true }, false);
    expect(storage.updateBucket).not.toHaveBeenCalled();
  });
  it("fails closed when target privacy cannot be verified", async () => {
    const { storage, bucket } = fixture("profile-photos", true, true);
    await expect(ensureRestoreBucketPrivacy(storage, bucket, { public: true }, false)).rejects.toThrow("privacy verification failed");
  });
  it("does not mutate an existing nonempty bucket without opt-in", async () => {
    const { storage, bucket } = fixture("profile-photos", true, false, true);
    await expect(ensureRestoreBucketPrivacy(storage, bucket, { public: true }, false)).rejects.toThrow("not empty");
    expect(storage.updateBucket).not.toHaveBeenCalled();
  });
});
