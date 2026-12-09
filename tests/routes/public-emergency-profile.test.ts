import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(), rateLimit: vi.fn(), config: vi.fn(), logger: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/logger", () => ({ logger: { error: mocks.logger } }));
vi.mock("@/domains/shared/repositories/config.repository", () => ({ ConfigRepository: { get: mocks.config } }));
vi.mock("@/lib/public-access/resolve-public-profile-by-chip", () => ({ resolvePublicProfileByChipShortCode: mocks.resolve }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: mocks.rateLimit }));
vi.mock("@/lib/request-ip", () => ({ getClientIp: () => "synthetic-ip" }));
vi.mock("@/lib/encryption", () => ({ decrypt: (value: string) => value }));

import { loadPublicEmergencyProfile } from "@/lib/public-access/load-public-emergency-profile";
import { GET } from "@/app/api/public/[shortCode]/route";

function request(shortCode: string) {
  return GET(new NextRequest("http://localhost/api/public/synthetic"), { params: Promise.resolve({ shortCode }) });
}

describe("shared emergency page and API authorization", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.rateLimit.mockResolvedValue({ allowed: true });
    mocks.config.mockResolvedValue(null);
    mocks.resolve.mockResolvedValue({ ok: false, reason: "chip_not_found" });
  });

  it("normalizes the code and uses the existing shared rate-limit key", async () => {
    const result = await loadPublicEmergencyProfile(" test-code ", "synthetic-ip");
    expect(result.status).toBe(404);
    expect(mocks.rateLimit).toHaveBeenCalledWith("profile_view", "synthetic-ip:TEST-CODE", {
      limit: 30, windowMs: 60000, productionFailureMode: "memory",
    });
    expect(mocks.resolve).toHaveBeenCalledWith("TEST-CODE");
  });

  it.each(["", "x".repeat(129)])("rejects malformed or oversized codes before lookup", async code => {
    expect((await loadPublicEmergencyProfile(code, "synthetic-ip")).status).toBe(404);
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });

  it.each([["chip_not_found", 404], ["chip_not_active", 403], ["chip_unassigned", 409], ["profile_not_found", 404], ["profile_not_public", 403], ["unsupported_context", 400]])(
    "never serializes a denied profile (%s)", async (reason, status) => {
      mocks.resolve.mockResolvedValue({ ok: false, reason, profile: { firstName: "PRIVATE_SENTINEL" } });
      const result = await loadPublicEmergencyProfile("TEST-CODE", "synthetic-ip");
      expect(result.status).toBe(status);
      expect(result.profile).toBeNull();
      const response = await request("TEST-CODE");
      expect(response.status).toBe(status);
      expect(response.headers.get("Cache-Control")).toContain("no-store");
      expect(await response.text()).not.toContain("PRIVATE_SENTINEL");
    }
  );

  it("returns rate-limit failure without touching the resolver, including demo", async () => {
    mocks.rateLimit.mockResolvedValue({ allowed: false, resetAt: Date.now() + 30000 });
    const response = await request("DEMO-ADMIN-VIP");
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it("distinguishes database failure from an invalid code", async () => {
    mocks.resolve.mockRejectedValue(new Error("PRIVATE_BACKEND_SENTINEL"));
    const result = await loadPublicEmergencyProfile("TEST-CODE", "synthetic-ip");
    expect(result.status).toBe(500);
    expect(result.profile).toBeNull();
    expect(JSON.stringify(result)).not.toContain("PRIVATE_BACKEND_SENTINEL");
  });

  it("shares the same allowlisted DTO without private identifiers or disabled fields", async () => {
    mocks.resolve.mockResolvedValue({ ok: true, profile: {
      id: "PRIVATE_PROFILE_ID", accountId: "PRIVATE_ACCOUNT_ID",
      firstName: "Synthetic", lastName: "Person", birthDate: null, sex: "M",
      profileType: "personal", bloodType: "Pendiente", allergies: "Synthetic allergy",
      insuranceProvider: "PRIVATE_INSURANCE", additionalNotes: "PRIVATE_NOTE",
      safeReturnAddress: "PRIVATE_ADDRESS",
      showInsuranceProviderPublic: false, showAdditionalNotesPublic: false,
      showSafeReturnPublic: false, showVulnerabilityStatusPublic: false,
      photoUrl: "/api/image-proxy?bucket=profile-photos&path=synthetic%2Fphoto.webp",
      contacts: [], organizationMembers: [],
    } });
    const result = await loadPublicEmergencyProfile("test-code", "synthetic-ip");
    expect(result.status).toBe(200);
    expect(result.profile?.photoUrl).toBe("/api/public/TEST-CODE/photo");
    expect(result.profile?.allergies).toBe("Synthetic allergy");
    expect(JSON.stringify(result.profile)).not.toContain("PRIVATE_");
    const response = await request("test-code");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ profile: result.profile });
  });
});
