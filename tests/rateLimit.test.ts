import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const evalCounter = vi.hoisted(() => vi.fn());
vi.mock("@upstash/redis", () => ({
  Redis: class {
    eval = evalCounter;
  },
}));

describe("rateLimit backend policy", () => {
  beforeEach(() => {
    vi.resetModules();
    evalCounter.mockReset();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.stubEnv("VERCEL_ENV", "development");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows up to the limit in the isolated development store", async () => {
    const { rateLimit } = await import("@/lib/rateLimit");
    const id = "test-ip";
    const namespace = "unittest";

    for (let i = 1; i <= 3; i += 1) {
      await expect(
        rateLimit(namespace, id, { limit: 3, windowMs: 60_000 })
      ).resolves.toMatchObject({ allowed: true, backend: "memory" });
    }

    await expect(
      rateLimit(namespace, id, { limit: 3, windowMs: 60_000 })
    ).resolves.toMatchObject({ allowed: false, backend: "memory" });
  });

  it("fails closed in production when the distributed backend is unavailable", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const { rateLimit } = await import("@/lib/rateLimit");

    await expect(
      rateLimit("login", "test-ip", { limit: 5, windowMs: 60_000 })
    ).resolves.toMatchObject({ allowed: false, backend: "unavailable" });
  });

  it("increments and sets expiry in a single Redis script", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only");
    vi.stubEnv("VERCEL_ENV", "production");
    const now = vi.spyOn(Date, "now").mockReturnValue(61_000);
    try {
      evalCounter.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
      const { rateLimit } = await import("@/lib/rateLimit");
      const options = { limit: 1, windowMs: 60_000 };
      await expect(rateLimit("login", "ip", options)).resolves.toEqual({
        allowed: true, remaining: 0, resetAt: 120_000, backend: "redis",
      });
      await expect(rateLimit("login", "ip", options)).resolves.toEqual({
        allowed: false, remaining: 0, resetAt: 120_000, backend: "redis",
      });
      expect(evalCounter).toHaveBeenCalledTimes(2);
      expect(evalCounter).toHaveBeenCalledWith(
        expect.stringContaining('redis.call("PEXPIRE"'),
        ["login:ip:1"], [59_000],
      );
    } finally {
      now.mockRestore();
    }
  });

  it("fails closed if the Redis script rejects or returns an invalid count", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only");
    vi.stubEnv("VERCEL_ENV", "production");
    evalCounter.mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce("1")
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(1.5);
    const { rateLimit } = await import("@/lib/rateLimit");
    for (let i = 0; i < 5; i++) {
      await expect(rateLimit("login", "ip", { limit: 5, windowMs: 60_000 }))
        .resolves.toMatchObject({ allowed: false, backend: "unavailable" });
    }
  });

  it("uses explicit memory degradation only for availability-sensitive routes", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const { rateLimit } = await import("@/lib/rateLimit");

    await expect(
      rateLimit("public-image", "test-ip", {
        limit: 5,
        windowMs: 60_000,
        productionFailureMode: "memory",
      })
    ).resolves.toMatchObject({ allowed: true, backend: "memory" });
  });
});
