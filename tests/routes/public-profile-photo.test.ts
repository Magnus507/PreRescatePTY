import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(), rateLimit: vi.fn(), ip: vi.fn(), download: vi.fn(), from: vi.fn(),
}));
vi.mock("@/lib/public-access/resolve-public-profile-by-chip", () => ({
  resolvePublicProfileByChipShortCode: mocks.resolve,
}));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: mocks.rateLimit }));
vi.mock("@/lib/request-ip", () => ({ getClientIp: mocks.ip }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ storage: { from: mocks.from } }) }));

import { GET } from "@/app/api/public/[shortCode]/photo/route";

const photo = "/api/image-proxy?bucket=profile-photos&path=user%2Fprofile.webp";
const active = { ok: true, profile: { id: "profile-1", photoUrl: photo } };
function request() {
  return GET(new NextRequest("http://localhost/api/public/test-code/photo?path=untrusted.webp"), {
    params: Promise.resolve({ shortCode: "test-code" }),
  });
}
describe("public emergency photo authorization", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://test.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only-key");
    mocks.resolve.mockResolvedValue(active);
    mocks.rateLimit.mockResolvedValue({ allowed: true });
    mocks.ip.mockReturnValue("127.0.0.1");
    mocks.from.mockReturnValue({ download: mocks.download });
    mocks.download.mockResolvedValue({ data: new Blob([new Uint8Array([1, 2, 3])]), error: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("serves only the current managed photo through the authorized chip, ignoring path input", async () => {
    const res = await request();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.get("X-Robots-Tag")).toContain("noimageindex");
    expect(mocks.resolve).toHaveBeenCalledTimes(2);
    expect(mocks.resolve).toHaveBeenCalledWith("TEST-CODE");
    expect(mocks.from).toHaveBeenCalledWith("profile-photos");
    expect(mocks.download).toHaveBeenCalledWith("user/profile.webp");
  });

  it.each(["chip_not_found", "chip_not_active", "chip_unassigned", "profile_not_public"])(
    "denies %s without downloading", async reason => {
      mocks.resolve.mockResolvedValue({ ok: false, reason });
      const res = await request();
      expect(res.status).toBe(404);
      expect(res.headers.get("Cache-Control")).toContain("no-store");
      expect(mocks.download).not.toHaveBeenCalled();
    }
  );

  it.each([null, "https://evil.test/photo.png", "/api/image-proxy?bucket=payment-proofs&path=user%2Freceipt.webp", "/api/image-proxy?bucket=profile-photos&path=user%2F..%2Ffile.webp"])(
    "denies unsupported photo references %s", async photoUrl => {
      mocks.resolve.mockResolvedValue({ ok: true, profile: { id: "profile-1", photoUrl } });
      expect((await request()).status).toBe(404);
      expect(mocks.download).not.toHaveBeenCalled();
    }
  );

  it("denies a photo replaced while download was in flight", async () => {
    mocks.resolve.mockResolvedValueOnce(active).mockResolvedValueOnce({
      ok: true, profile: { id: "profile-1", photoUrl: photo.replace("profile.webp", "new.webp") },
    });
    expect((await request()).status).toBe(404);
  });

  it("denies a profile hidden while download was in flight", async () => {
    mocks.resolve.mockResolvedValueOnce(active).mockResolvedValueOnce({ ok: false, reason: "profile_not_public" });
    expect((await request()).status).toBe(404);
  });

  it("denies excessive requests before lookup", async () => {
    mocks.rateLimit.mockResolvedValue({ allowed: false });
    expect((await request()).status).toBe(429);
    expect(mocks.resolve).not.toHaveBeenCalled();
  });
});
