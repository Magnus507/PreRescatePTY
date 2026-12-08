import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertIntegrationDatabaseReady,
  createIntegrationPrismaClient,
  prepareIntegrationEnvironment,
  seedIntegrationUser,
} from "./integration-db";
import {
  consumeMfaRecoveryCode,
  countRemainingMfaRecoveryCodes,
  consumeVerifiedMfaTotp,
  generateMfaRecoveryCodes,
  replaceMfaRecoveryCodes,
} from "@/domains/users/services/mfa.service";

import { consumeRecoveryLogin } from "@/lib/auth";

const db = createIntegrationPrismaClient();
const run = `block2-mfa-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const totpUser = `${run}-totp`;
const recoveryUser = `${run}-recovery`;
const staleUser = `${run}-stale`;
const raceUser = `${run}-race`;

describe("real PostgreSQL MFA replay serialization", () => {
  beforeAll(async () => {
    prepareIntegrationEnvironment();
    await assertIntegrationDatabaseReady(db);
  });

  afterAll(async () => {
    await db.systemConfig.deleteMany({
      where: {
        key: {
          in: [
            `security:mfa:totp:${totpUser}`,
            `security:mfa:recovery:${recoveryUser}`,
            `security:mfa:recovery:${staleUser}`,
            `security:mfa:recovery:${raceUser}`,
          ],
        },
      },
    });
    await db.user.deleteMany({ where: { id: { in: [staleUser, raceUser] } } });
    await db.$disconnect();
  });

  it("allows exactly one concurrent consumer for the same TOTP", async () => {
    const acceptedAt = new Date("2026-09-09T15:30:00.000Z");
    const results = await Promise.all([
      db.$transaction((tx) => consumeVerifiedMfaTotp(tx, totpUser, "123456", acceptedAt)),
      db.$transaction((tx) => consumeVerifiedMfaTotp(tx, totpUser, "123456", acceptedAt)),
    ]);
    expect(results.sort()).toEqual([false, true]);

    const replay = await db.$transaction((tx) =>
      consumeVerifiedMfaTotp(tx, totpUser, "123456", new Date(acceptedAt.getTime() + 30_000))
    );
    expect(replay).toBe(false);
  });

  it("allows exactly one concurrent consumer for the same recovery code", async () => {
    const [code] = generateMfaRecoveryCodes(1);
    await db.$transaction((tx) => replaceMfaRecoveryCodes(tx, recoveryUser, [code]));

    const results = await Promise.all([
      db.$transaction((tx) => consumeMfaRecoveryCode(tx, recoveryUser, code)),
      db.$transaction((tx) => consumeMfaRecoveryCode(tx, recoveryUser, code)),
    ]);
    expect(results.sort()).toEqual([false, true]);
  });
  async function recoveryFixture(id: string, count: number) {
    await seedIntegrationUser(db, { id, email: `${id}@test.local`, sessionVersion: 7 });
    const user = await db.user.update({
      where: { id }, data: { mfaEnabled: true, mfaSecret: "integration-only-placeholder" },
    });
    const codes = generateMfaRecoveryCodes(count);
    await db.$transaction(tx => replaceMfaRecoveryCodes(tx, id, codes));
    return { user, codes };
  }

  it("rolls back real recovery-code consumption when the verified session was revoked", async () => {
    const { user, codes } = await recoveryFixture(staleUser, 1);
    const [code] = codes;
    await db.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
    await expect(db.$transaction(tx => consumeRecoveryLogin(tx, user, code))).rejects.toThrow("INVALID_MFA");
    expect(await countRemainingMfaRecoveryCodes(db, user.id)).toBe(1);
    const current = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(current.sessionVersion).toBe(8);
    // A fresh verified snapshot can still use the code exactly once.
    expect(await db.$transaction(tx => consumeRecoveryLogin(tx, current, code))).toBe(9);
    expect(await countRemainingMfaRecoveryCodes(db, user.id)).toBe(0);
  });

  it("allows only one concurrent recovery login from a shared session snapshot", async () => {
    const { user, codes } = await recoveryFixture(raceUser, 2);
    const results = await Promise.allSettled(codes.map(code =>
      db.$transaction(tx => consumeRecoveryLogin(tx, user, code))
    ));
    expect(results.filter(result => result.status === "fulfilled")).toEqual([{ status: "fulfilled", value: 8 }]);
    const rejected = results.filter(result => result.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({ reason: { message: "INVALID_MFA" } });
    expect(await countRemainingMfaRecoveryCodes(db, user.id)).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).sessionVersion).toBe(8);
  });

});
