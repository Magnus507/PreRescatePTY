import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import {
  assertIntegrationDatabaseReady,
  createIntegrationPrismaClient,
  prepareIntegrationEnvironment,
  seedIntegrationUser,
} from "./integration-db";

// PostgreSQL and the public resolver are real. Only the external Storage
// transport and rate limiter are replaced; no network or live photos.
const storage = vi.hoisted(() => ({ download: vi.fn(), from: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ storage: { from: storage.from } }),
}));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/request-ip", () => ({ getClientIp: () => "127.0.0.1" }));

const db = createIntegrationPrismaClient();
const run = "photo-" + randomUUID();
const ids = { account: run + "-account", user: run + "-user", profile: run + "-profile", chip: run + "-chip" };
const code = run.toUpperCase();
const oldPath = ids.user + "/old.png";
const newPath = ids.user + "/new.png";
const reference = (path: string) => "/api/image-proxy?bucket=profile-photos&path=" + encodeURIComponent(path);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");

let GET: typeof import("@/app/api/public/[shortCode]/photo/route").GET;
function photo() {
  return GET(new NextRequest("http://localhost/api/public/" + code + "/photo"), {
    params: Promise.resolve({ shortCode: code }),
  });
}

describe("public emergency photo: real PostgreSQL lifecycle, synthetic storage", () => {
  beforeAll(async () => {
    prepareIntegrationEnvironment();
    await assertIntegrationDatabaseReady(db);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://photo-test.invalid");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-test-only");
    ({ GET } = await import("@/app/api/public/[shortCode]/photo/route"));
    await db.account.create({ data: { id: ids.account, accountName: run } });
    await seedIntegrationUser(db, { id: ids.user, email: run + "@example.invalid", accountId: ids.account });
    await db.profile.create({ data: {
      id: ids.profile, userId: ids.user, accountId: ids.account,
      firstName: "Synthetic", lastName: "Photo", bloodType: "Pendiente",
      photoUrl: reference(oldPath), profileVisibilityStatus: "active",
    } });
    await db.chip.create({ data: {
      id: ids.chip, shortCode: code, serialPublic: run,
      qrUrl: "https://example.invalid/e/" + code, nfcUrl: "https://example.invalid/e/" + code,
      status: "activated", activatedAt: new Date(), accountId: ids.account,
      ownerUserId: ids.user, assignedProfileId: ids.profile,
      serviceStatus: "expired", serviceEndDate: new Date("2020-01-01"),
    } });
  });

  beforeEach(async () => {
    storage.download.mockReset();
    storage.from.mockReset();
    storage.from.mockReturnValue({ download: storage.download });
    storage.download.mockResolvedValue({ data: new Blob([new Uint8Array(png)], { type: "image/png" }), error: null });
    await db.profile.update({ where: { id: ids.profile }, data: { profileVisibilityStatus: "active", photoUrl: reference(oldPath) } });
  });

  afterAll(async () => {
    try {
      await db.chip.deleteMany({ where: { id: ids.chip } });
      await db.profile.deleteMany({ where: { id: ids.profile } });
      await db.user.deleteMany({ where: { id: ids.user } });
      await db.account.deleteMany({ where: { id: ids.account } });
    } finally {
      vi.unstubAllEnvs();
      await db.$disconnect();
    }
  });

  it("serves synthetic image bytes for an activated visible profile despite expired commercial service", async () => {
    const res = await photo();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(png);
    expect(storage.from).toHaveBeenCalledWith("profile-photos");
    expect(storage.download).toHaveBeenCalledWith(oldPath);
  });

  it("denies hidden and removed photo references before storage access", async () => {
    await db.profile.update({ where: { id: ids.profile }, data: { profileVisibilityStatus: "hidden" } });
    expect((await photo()).status).toBe(404);
    await db.profile.update({ where: { id: ids.profile }, data: { profileVisibilityStatus: "active", photoUrl: null } });
    expect((await photo()).status).toBe(404);
    expect(storage.download).not.toHaveBeenCalled();
  });

  it("rejects old bytes when the actual profile reference changes during the download", async () => {
    storage.download.mockImplementationOnce(async () => {
      await db.profile.update({ where: { id: ids.profile }, data: { photoUrl: reference(newPath) } });
      return { data: new Blob([new Uint8Array(png)]), error: null };
    });
    expect((await photo()).status).toBe(404);
    expect((await photo()).status).toBe(200);
    expect(storage.download).toHaveBeenLastCalledWith(newPath);
  });

  it("rejects bytes if the actual profile is hidden during download", async () => {
    storage.download.mockImplementationOnce(async () => {
      await db.profile.update({ where: { id: ids.profile }, data: { profileVisibilityStatus: "hidden" } });
      return { data: new Blob([new Uint8Array(png)]), error: null };
    });
    expect((await photo()).status).toBe(404);
  });
});
