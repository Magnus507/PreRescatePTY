import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { assertCorporateProofUnused, corporateProofPath, corporateProofUrl, registerCorporateProofStaging } from "@/lib/corporate-payment-proof";
import { assertIntegrationDatabaseReady, createIntegrationPrismaClient, prepareIntegrationEnvironment } from "./integration-db";

const db = createIntegrationPrismaClient();
describe("corporate proof concurrent claim", () => {
  beforeAll(async () => {
    prepareIntegrationEnvironment();
    await assertIntegrationDatabaseReady(db);
  });
  afterAll(async () => { await db.$disconnect(); });

  it("allows only one of two simultaneous order transactions for the same proof", async () => {
    const path = corporateProofPath("test-owner", "test-org", "image/png")!;
    const url = corporateProofUrl(path);
    await registerCorporateProofStaging(db, path);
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
      expect(await db.storageCleanupOutbox.count({ where: { objectKey: `payment-proofs:${path}` } })).toBe(0);
      await db.order.updateMany({ where: { paymentProofUrl: url }, data: { paymentProofUrl: null } });
      await expect(db.$transaction(tx => assertCorporateProofUnused(tx, url))).rejects.toThrow("corporate_proof_already_used");
    } finally {
      await db.order.deleteMany({ where: { id: { in: ids } } });
      await db.storageCleanupOutbox.deleteMany({ where: { objectKey: `payment-proofs:${path}` } });
    }
  });

  it("restores staging on rollback and never permits a claim once the worker owns the row", async () => {
    const path = corporateProofPath("test-owner", "test-org", "image/png")!;
    const url = corporateProofUrl(path);
    const key = `payment-proofs:${path}`;
    await registerCorporateProofStaging(db, path);
    try {
      await expect(db.$transaction(async tx => {
        await assertCorporateProofUnused(tx, url);
        throw new Error("synthetic rollback");
      })).rejects.toThrow("synthetic rollback");
      expect(await db.storageCleanupOutbox.findUnique({ where: { objectKey: key } })).toMatchObject({ status: "pending" });
      await db.storageCleanupOutbox.update({ where: { objectKey: key }, data: { status: "processing", attempts: 1 } });
      await expect(db.$transaction(tx => assertCorporateProofUnused(tx, url))).rejects.toThrow("corporate_proof_already_used");
      expect(await db.storageCleanupOutbox.findUnique({ where: { objectKey: key } })).toMatchObject({ status: "processing" });
    } finally {
      await db.storageCleanupOutbox.deleteMany({ where: { objectKey: key } });
    }
  });

  it("refuses expired or unregistered staging even before the cleanup worker runs", async () => {
    const path = corporateProofPath("test-owner", "test-org", "image/png")!;
    const url = corporateProofUrl(path);
    const key = `payment-proofs:${path}`;
    await expect(db.$transaction(tx => assertCorporateProofUnused(tx, url))).rejects.toThrow("corporate_proof_already_used");
    await registerCorporateProofStaging(db, path, new Date(Date.now() - 48 * 60 * 60_000));
    try {
      await expect(db.$transaction(tx => assertCorporateProofUnused(tx, url))).rejects.toThrow("corporate_proof_already_used");
      expect(await db.storageCleanupOutbox.findUnique({ where: { objectKey: key } })).toMatchObject({ status: "pending" });
    } finally {
      await db.storageCleanupOutbox.deleteMany({ where: { objectKey: key } });
    }
  });
});
