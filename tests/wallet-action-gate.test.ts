import { describe, expect, it } from "vitest";
import { createWalletActionGate } from "@/lib/drops/use-wallet-action-gate";

describe("shared wallet action gate", () => {
  it("blocks synchronous duplicate submissions before React can render", () => {
    const gate = createWalletActionGate();
    expect(gate.tryAcquire("redeem-pass")).toBe(true);
    expect(gate.tryAcquire("redeem-pass")).toBe(false);
    gate.release();
    expect(gate.tryAcquire("redeem-pass")).toBe(true);
  });
  it("serializes Drops and Rewards actions within the same screen", () => {
    const gate = createWalletActionGate();
    expect(gate.tryAcquire("assign-credit")).toBe(true);
    expect(gate.tryAcquire("spend")).toBe(false);
    expect(gate.tryAcquire("mission")).toBe(false);
    gate.release();
    expect(gate.tryAcquire("mission")).toBe(true);
  });
  it("does not share lock state between mounted wallets", () => {
    const first = createWalletActionGate();
    const second = createWalletActionGate();
    expect(first.tryAcquire("assign-pass")).toBe(true);
    expect(second.tryAcquire("assign-pass")).toBe(true);
  });
});
