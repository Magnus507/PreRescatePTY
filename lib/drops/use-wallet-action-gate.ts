"use client";

import { useRef, useState } from "react";

/** One in-flight wallet action across the mounted Drops and Rewards UI.
 * This is a client guard, not a substitute for database transaction integrity.
 */
export function createWalletActionGate() {
  let active: string | null = null;
  return {
    tryAcquire(key: string) {
      if (active !== null) return false;
      active = key;
      return true;
    },
    release() { active = null; },
  };
}

export function useWalletActionGate() {
  const lock = useRef(createWalletActionGate());
  const [busy, setBusy] = useState<string | null>(null);
  return {
    busy,
    tryAcquire(key: string) {
      if (!lock.current.tryAcquire(key)) return false;
      setBusy(key);
      return true;
    },
    release() {
      lock.current.release();
      setBusy(null);
    },
  };
}

export type WalletActionGate = ReturnType<typeof useWalletActionGate>;
