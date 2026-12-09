import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { assertCorporateProofUnused, corporateProofPath, corporateProofUrl } from "@/lib/corporate-payment-proof";
import { assertIntegrationDatabaseReady, createIntegrationPrismaClient, prepareIntegrationEnvironment } from "./integration-db";

const db = createIntegrationPrismaClient();
describe("corporate proof concurrent claim", () => {
  beforeAll(async () => {
    prepareIntegrationEnvironment();
    await assertIntegrationDatabaseReady(db);
  });
  afterAll(async () => { await db.$disconnect(); });

  it("allows only one of two simultaneous order transactions for the same proof", async () => {
    const url = corporateProofUrl(corporateProofPath("test-owner", "test-org", "image/png")!);
    const ids = [randomUUID(), randomUUID()];
    const claim = (id: string) => db.$transaction(async tx => {
      await assertCorporateProofUnused(tx, url);
      return tx.order.create({ data: { id, amount: "1.00", paymentProofUrl: url } });
    }, { isolationLevel: "ReadCommitted" });
    try {
      const results = await Promise.allSettled(ids.map(claim));
      expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
      const failures = results.filter(r => r.status === "rejected");
      expect(failures).toHaveLength(1);
      expect(failures[0]?.reason).toMatchObject({ message: "corporate_proof_already_used" });
      expect(await db.order.count({ where: { paymentProofUrl: url } })).toBe(1);
    } finally {
      await db.order.deleteMany({ where: { id: { in: ids } } });
    }
  });
});
