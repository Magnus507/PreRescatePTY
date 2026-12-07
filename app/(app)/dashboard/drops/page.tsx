"use client";

import { useCallback, useEffect, useRef, useMemo, useState } from "react";
import {
  Award,
  CheckCircle2,
  Coins,
  Gift,
  History,
  KeyRound,
  Layers3,
  Loader2,
  LockKeyhole,
  RefreshCw,
  Sparkles,
  Ticket,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import { RewardsPanel } from "./_components/RewardsPanel";
import { ActionButton } from "@/components/ui/action-button";
import { useWalletActionGate } from "@/lib/drops/use-wallet-action-gate";

type DropStatus =
  | "active"
  | "goal_reached"
  | "closed"
  | "drawn"
  | "finalized";

type DropItem = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  prizeLabel: string;
  imageUrl: string | null;
  targetPasses: number;
  status: DropStatus;
  assignedPurchasePasses: number;
  bonusEntries: number;
  progressPercent: number;
  draw: {
    winnerEntryCode: string;
    drawnAt: string;
  } | null;
};

type DropPass = {
  id: string;
  code: string;
  status: "available" | "assigned";
  earnedAt: string;
  assignedAt: string | null;
  drop: {
    id: string;
    title: string;
    prizeLabel: string;
  } | null;
};

type BonusEntry = {
  id: string;
  code: string;
  reason: string;
  createdAt: string;
  drop: {
    id: string;
    title: string;
    prizeLabel: string;
  };
};

type Snapshot = {
  availablePassCount: number;
  bonusCreditBalance: number;
  drops: DropItem[];
  passes: DropPass[];
  bonusEntries: BonusEntry[];
};

const EMPTY: Snapshot = {
  availablePassCount: 0,
  bonusCreditBalance: 0,
  drops: [],
  passes: [],
  bonusEntries: [],
};

function statusLabel(status: DropStatus) {
  if (status === "active") return "Abierto";
  if (status === "goal_reached") return "Meta alcanzada";
  if (status === "closed") return "Cerrado";
  if (status === "drawn") return "Sorteado";
  return "Finalizado";
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString("es-PA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function DropsPage() {
  const [data, setData] = useState<Snapshot>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [snapshotReady, setSnapshotReady] = useState(false);
  const [snapshotError, setSnapshotError] = useState(false);
  const gate = useWalletActionGate();
  const [assigningDropId, setAssigningDropId] = useState<string | null>(null);
  const [assigningCreditDropId, setAssigningCreditDropId] = useState<string | null>(null);
  const [bonusCreditCode, setBonusCreditCode] = useState("");
  const [redeemingCredit, setRedeemingCredit] = useState(false);
  const [passGrantCode, setPassGrantCode] = useState("");
  const [redeemingPass, setRedeemingPass] = useState(false);
  const [mobileSection, setMobileSection] = useState<
    "drops" | "rewards" | "activity"
  >("drops");

  const readInFlight = useRef<Promise<void> | null>(null);
  const load = useCallback(() => {
    if (readInFlight.current) return readInFlight.current;
    const pending = (async () => {
    try {
      const response = await fetch(`/api/drops?_t=${Date.now()}`, {
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error || "No se pudieron cargar los Drops.");
      }
      if (!Number.isSafeInteger(body.availablePassCount) || body.availablePassCount < 0 || !Number.isSafeInteger(body.bonusCreditBalance) || body.bonusCreditBalance < 0 || !Array.isArray(body.drops) || !Array.isArray(body.passes) || !Array.isArray(body.bonusEntries)) {
        throw new Error("Respuesta de saldos no válida.");
      }
      setData(body);
      setSnapshotReady(true);
      setSnapshotError(false);
    } catch (error) {
      setSnapshotReady(false);
      setSnapshotError(true);
      toast.error(
        error instanceof Error ? error.message : "No se pudieron cargar los Drops."
      );
    } finally {
      setLoading(false);
    }
    })();
    readInFlight.current = pending;
    void pending.finally(() => { if (readInFlight.current === pending) readInFlight.current = null; });
    return pending;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const availablePass = useMemo(
    () => data.passes.find((pass) => pass.status === "available") ?? null,
    [data.passes]
  );

  const userEntryCodes = useMemo(
    () =>
      new Set([
        ...data.passes.map((pass) => pass.code),
        ...data.bonusEntries.map((entry) => entry.code),
      ]),
    [data.bonusEntries, data.passes]
  );

  async function redeemCredit() {
    const code = bonusCreditCode.trim();
    if (!code) {
      toast.error("Ingresa tu Bonus Credit.");
      return;
    }

    if (!snapshotReady || !gate.tryAcquire("redeem-credit")) return;
    setRedeemingCredit(true);
    try {
      const response = await fetch("/api/drops/bonus-credits/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error || "No se pudo reclamar el Bonus Credit.");
      }

      if (body.kind === "wallet_credit") {
        toast.success(
          `Bonus Credit general reclamado. +${body.creditAmount} a tu saldo. Disponible: ${body.balance}.`
        );
      } else {
        toast.success(
          `Bonus Credit reclamado. Recibiste la entrada ${body.entry.code} para ${body.drop.title}.`
        );
      }
      setBonusCreditCode("");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudo reclamar el Bonus Credit."
      );
      // A lost response may still have committed; reconcile before another action.
      await load();
    } finally {
      setRedeemingCredit(false);
      gate.release();
    }
  }

  async function redeemPassCode() {
    const code = passGrantCode.trim();
    if (!code) {
      toast.error("Ingresa tu código especial de Drop Pass.");
      return;
    }

    if (!snapshotReady || !gate.tryAcquire("redeem-pass")) return;
    setRedeemingPass(true);
    try {
      const response = await fetch("/api/drops/pass-codes/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error || "No se pudo reclamar el Drop Pass.");
      }
      toast.success(`Drop Pass ${body.pass.code} agregado a tu saldo.`);
      setPassGrantCode("");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo reclamar el Drop Pass."
      );
      // A lost response may still have committed; reconcile before another action.
      await load();
    } finally {
      setRedeemingPass(false);
      gate.release();
    }
  }

  async function assignCredit(dropId: string) {
    if (data.bonusCreditBalance < 1) {
      toast.error("No tienes Bonus Credits disponibles.");
      return;
    }

    if (!snapshotReady || !gate.tryAcquire("assign-credit")) return;
    setAssigningCreditDropId(dropId);
    try {
      const response = await fetch("/api/rewards/credits/spend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dropId }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error || "No se pudo asignar el Bonus Credit.");
      }
      toast.success(
        `Bonus Credit asignado. Entrada ${body.entry.code} creada para ${body.drop.title}.`
      );
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo asignar el Bonus Credit."
      );
      // A lost response may still have committed; reconcile before another action.
      await load();
    } finally {
      setAssigningCreditDropId(null);
      gate.release();
    }
  }

  async function assignPass(dropId: string) {
    if (!availablePass) {
      toast.error("No tienes Drop Pass disponibles.");
      return;
    }

    if (!snapshotReady || !gate.tryAcquire("assign-pass")) return;
    setAssigningDropId(dropId);
    try {
      const response = await fetch(
        `/api/drops/passes/${availablePass.id}/assign`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dropId }),
        }
      );
      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(body.error || "No se pudo asignar el pase.");
      }

      toast.success(
        body.goalReached
          ? "Pase asignado. Este Drop alcanzó su meta."
          : "Drop Pass asignado."
      );
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "No se pudo asignar el pase."
      );
      // A lost response may still have committed; reconcile before another action.
      await load();
    } finally {
      setAssigningDropId(null);
      gate.release();
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[55vh] flex-col items-center justify-center gap-4">
        <div className="flex h-16 w-16 items-center justify-center rounded-[1.6rem] border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#101826]">
          <Loader2 className="h-7 w-7 animate-spin text-[#DA1A21]" />
        </div>
        <p className="text-sm font-black text-slate-500">
          Preparando tus Drop Passes…
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-[calc(env(safe-area-inset-bottom)+2rem)] sm:space-y-7 sm:pb-10">
      {snapshotError && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <span>Saldo no verificado. Actualiza antes de reclamar o asignar.</span>
          <ActionButton tone="neutral" disabled={gate.busy !== null} onClick={() => void load()}>Actualizar saldos</ActionButton>
        </div>
      )}
      <section className="overflow-hidden rounded-[1.5rem] border border-slate-200/80 bg-[radial-gradient(circle_at_top_right,rgba(218,26,33,.14),transparent_34%),linear-gradient(135deg,#ffffff_0%,#f8fafc_100%)] p-4 shadow-[0_24px_70px_-46px_rgba(15,23,42,.3)] dark:border-white/10 dark:bg-[radial-gradient(circle_at_top_right,rgba(218,26,33,.16),transparent_34%),linear-gradient(135deg,#0c1422_0%,#07111d_100%)] sm:rounded-[2rem] sm:p-8">
        <div className="flex flex-col gap-4 sm:gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#DA1A21]/15 bg-[#DA1A21]/5 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-[#DA1A21]">
              <Sparkles className="h-3.5 w-3.5" />
              Pre-Rescate Drops
            </div>
            <h1 className="mt-3 text-[1.72rem] font-black leading-[1.04] tracking-[-0.045em] text-slate-950 dark:text-white sm:mt-4 sm:text-5xl">
              Tus compras ahora pueden abrir nuevas oportunidades.
            </h1>
            <p className="mt-2 max-w-xl text-[13px] font-medium leading-5 text-slate-500 dark:text-slate-400 sm:mt-3 sm:text-sm sm:leading-6">
              Cada $25 de compras elegibles genera 1 Drop Pass. Tú decides a
              cuál Drop asignarlo. Una vez asignado, el pase queda fijo.
            </p>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:min-w-[220px] lg:grid-cols-1">
            <div className="flex items-center justify-between rounded-[1.15rem] border border-white/80 bg-white/85 px-4 py-3 shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/[0.04] sm:block sm:rounded-[1.5rem] sm:p-5">
              <p className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-400">
                Drop Pass disponibles
              </p>
              <div className="flex items-end gap-2 sm:mt-2 sm:gap-3">
                <span className="text-3xl font-black tracking-[-0.06em] text-slate-950 dark:text-white sm:text-5xl">
                  {snapshotReady ? data.availablePassCount : "—"}
                </span>
                <Ticket className="mb-0.5 h-5 w-5 text-[#DA1A21] sm:mb-1 sm:h-7 sm:w-7" />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-[1.15rem] border border-violet-200/80 bg-white/85 px-4 py-3 shadow-sm backdrop-blur dark:border-violet-500/20 dark:bg-white/[0.04] sm:block sm:rounded-[1.5rem] sm:p-5">
              <p className="text-[9px] font-black uppercase tracking-[0.22em] text-violet-500">
                Bonus Credits disponibles
              </p>
              <div className="flex items-end gap-2 sm:mt-2 sm:gap-3">
                <span className="text-3xl font-black tracking-[-0.06em] text-slate-950 dark:text-white sm:text-5xl">
                  {snapshotReady ? data.bonusCreditBalance : "—"}
                </span>
                <Coins className="mb-0.5 h-5 w-5 text-violet-600 sm:mb-1 sm:h-7 sm:w-7" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <nav
        aria-label="Secciones de Drops"
        className="grid grid-cols-3 gap-1 rounded-[1.15rem] border border-slate-200 bg-white/90 p-1.5 shadow-sm dark:border-white/10 dark:bg-[#0b1421] lg:hidden"
      >
        {[
          { id: "drops" as const, label: "Drops", icon: Layers3 },
          { id: "rewards" as const, label: "Rewards", icon: Sparkles },
          { id: "activity" as const, label: "Actividad", icon: History },
        ].map((item) => {
          const active = mobileSection === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setMobileSection(item.id)}
              aria-pressed={active}
              className={
                "flex min-h-12 items-center justify-center gap-1.5 rounded-[.9rem] px-2 text-[11px] font-black transition " +
                (active
                  ? "bg-slate-950 text-white shadow-sm dark:bg-white dark:text-slate-950"
                  : "text-slate-500 dark:text-slate-400")
              }
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div
        className={
          "space-y-4 lg:block lg:space-y-7 " +
          (mobileSection === "rewards" ? "block" : "hidden")
        }
      >
        <RewardsPanel onChanged={load} balanceOverride={snapshotReady ? data.bonusCreditBalance : undefined} walletReady={snapshotReady} gate={gate} />

      <section className="rounded-[1.35rem] border border-rose-200/70 bg-rose-50/40 p-4 dark:border-rose-500/20 dark:bg-rose-500/[0.04] sm:rounded-[1.75rem] sm:p-6">
        <div className="flex flex-col gap-3 sm:gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Ticket className="h-5 w-5 text-[#DA1A21]" />
              <h2 className="font-black text-slate-950 dark:text-white">
                ¿Tienes un código especial de Drop Pass?
              </h2>
            </div>
            <p className="mt-1.5 max-w-2xl text-[11px] leading-[1.15rem] text-slate-500 sm:mt-2 sm:text-xs sm:leading-5">
              Los códigos DPG son para soporte o correcciones. Cada código válido se usa una sola vez y agrega 1 Drop Pass disponible a tu cuenta.
            </p>
          </div>
          <div className="flex w-full max-w-xl flex-col gap-2 sm:flex-row">
            <input
              value={passGrantCode}
              disabled={!snapshotReady || gate.busy !== null}
              onChange={(event) => setPassGrantCode(event.target.value.toUpperCase())}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void redeemPassCode();
                }
              }}
              aria-label="Código Drop Pass"
              placeholder="DPG-XXXX-XXXX-XXXX"
              autoComplete="off"
              className="h-12 min-w-0 flex-1 rounded-xl border border-rose-200 bg-white px-3 font-mono text-[13px] font-black uppercase tracking-wide text-slate-800 outline-none focus:border-[#DA1A21] dark:border-rose-500/20 dark:bg-[#0b1421] dark:text-white sm:rounded-2xl sm:px-4 sm:text-sm"
            />
            <ActionButton
              type="button"
              disabled={!snapshotReady || gate.busy !== null || !passGrantCode.trim()}
              onClick={() => void redeemPassCode()}
              tone="brand"
              busy={redeemingPass}
              className="h-12 px-4 sm:px-5"
            >
              {redeemingPass ? <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" /> : <Ticket aria-hidden="true" className="h-4 w-4 shrink-0" />}
              {redeemingPass ? "Reclamando Pass…" : "Reclamar Pass"}
            </ActionButton>
          </div>
        </div>
      </section>

      <section className="rounded-[1.35rem] border border-blue-200/70 bg-blue-50/50 p-4 dark:border-blue-500/20 dark:bg-blue-500/[0.04] sm:rounded-[1.75rem] sm:p-6">
        <div className="flex flex-col gap-3 sm:gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-blue-600" />
              <h2 className="font-black text-slate-950 dark:text-white">
                ¿Tienes un Bonus Credit?
              </h2>
            </div>
            <p className="mt-1.5 max-w-2xl text-[11px] leading-[1.15rem] text-slate-500 sm:mt-2 sm:text-xs sm:leading-5">
              Ingresa el código que recibiste. Si el código es general, suma
              Bonus Credits a tu saldo para que luego elijas el Drop. Si está
              asociado a un Drop, crea su Bonus Entry directamente.
            </p>
          </div>

          <div className="flex w-full max-w-xl flex-col gap-2 sm:flex-row">
            <input
              value={bonusCreditCode}
              disabled={!snapshotReady || gate.busy !== null}
              onChange={(event) =>
                setBonusCreditCode(event.target.value.toUpperCase())
              }
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void redeemCredit();
                }
              }}
              aria-label="Código Bonus Credit"
              placeholder="BC-XXXX-XXXX-XXXX"
              autoComplete="off"
              className="h-12 min-w-0 flex-1 rounded-xl border border-blue-200 bg-white px-3 font-mono text-[13px] font-black uppercase tracking-wide text-slate-800 outline-none focus:border-blue-500 dark:border-blue-500/20 dark:bg-[#0b1421] dark:text-white sm:rounded-2xl sm:px-4 sm:text-sm"
            />
            <ActionButton
              type="button"
              disabled={!snapshotReady || gate.busy !== null || !bonusCreditCode.trim()}
              onClick={() => void redeemCredit()}
              tone="info"
              busy={redeemingCredit}
              className="h-12 px-4 sm:px-5"
            >
              {redeemingCredit ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />
              ) : (
                <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0" />
              )}
              {redeemingCredit ? "Reclamando Bonus…" : "Reclamar Bonus"}
            </ActionButton>
          </div>
        </div>
      </section>

      </div>

      <section
        className={
          (mobileSection === "drops" ? "block" : "hidden") + " lg:block"
        }
      >
        <div className="mb-3 flex items-center justify-between gap-3 sm:mb-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#DA1A21]">
              Drops
            </p>
            <h2 className="mt-0.5 text-xl font-black tracking-tight text-slate-950 dark:text-white sm:mt-1 sm:text-2xl">
              Elige dónde participar
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Actualizar Drops"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-[#DA1A21]/25 hover:text-[#DA1A21] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 sm:h-11 sm:w-auto sm:gap-2 sm:rounded-2xl sm:px-4 sm:text-xs sm:font-black"
          >
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>

        {data.drops.length === 0 ? (
          <div className="rounded-[1.35rem] border border-dashed border-slate-300 bg-white p-7 text-center sm:rounded-[2rem] sm:p-10 dark:border-white/15 dark:bg-white/[0.03]">
            <Gift className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-4 font-black text-slate-700 dark:text-slate-200">
              Todavía no hay Drops publicados.
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Tus pases disponibles permanecerán guardados.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {data.drops.map((drop) => {
              const isOpen = drop.status === "active";
              const isWinner = Boolean(
                drop.draw?.winnerEntryCode &&
                  userEntryCodes.has(drop.draw.winnerEntryCode)
              );

              return (
                <article
                  key={drop.id}
                  className="overflow-hidden rounded-[1.15rem] border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b1421] sm:rounded-[1.75rem]"
                >
                  {drop.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={drop.imageUrl}
                      alt=""
                      className="h-28 w-full object-cover min-[390px]:h-32 sm:h-44"
                    />
                  ) : (
                    <div className="flex h-24 items-center justify-center bg-[radial-gradient(circle_at_center,rgba(218,26,33,.15),transparent_55%),linear-gradient(135deg,#0d1725,#07111d)]">
                      <Gift className="h-12 w-12 text-white/80" />
                    </div>
                  )}

                  <div className="p-3.5 sm:p-6">
                    <div className="flex items-start justify-between gap-2.5 sm:gap-3">
                      <div>
                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-slate-500 dark:bg-white/5 dark:text-slate-300">
                          {statusLabel(drop.status)}
                        </span>
                        <h3 className="mt-1.5 text-[1.05rem] font-black tracking-tight text-slate-950 dark:text-white sm:mt-3 sm:text-xl">
                          {drop.title}
                        </h3>
                        <p className="mt-1 text-sm font-black text-[#DA1A21]">
                          {drop.prizeLabel}
                        </p>
                      </div>
                      <Trophy className="mt-1 h-5 w-5 shrink-0 text-amber-500 sm:h-7 sm:w-7" />
                    </div>

                    {drop.description && (
                      <p className="mt-2 line-clamp-2 text-[12px] leading-[1.15rem] text-slate-500 dark:text-slate-400 sm:mt-4 sm:line-clamp-none sm:text-sm sm:leading-6">
                        {drop.description}
                      </p>
                    )}

                    <div className="mt-4 sm:mt-5">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-[0.12em]">
                        <span className="text-slate-400">Meta pagada</span>
                        <span className="text-slate-700 dark:text-slate-200">
                          {drop.assignedPurchasePasses} / {drop.targetPasses}
                        </span>
                      </div>
                      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/5">
                        <div
                          className="h-full rounded-full bg-[linear-gradient(90deg,#DA1A21,#ff5960)] transition-[width] duration-500"
                          style={{ width: `${drop.progressPercent}%` }}
                        />
                      </div>
                      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:mt-3">
                        <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/[0.035]">
                          <p className="text-sm font-black text-slate-800 dark:text-slate-100">
                            {drop.progressPercent}%
                          </p>
                          <p className="text-[9px] font-bold uppercase tracking-[0.09em] text-slate-400">
                            completado
                          </p>
                        </div>
                        <div className="rounded-xl bg-amber-50 px-3 py-2 dark:bg-amber-500/[0.05]">
                          <p className="text-sm font-black text-amber-700 dark:text-amber-300">
                            {drop.bonusEntries}
                          </p>
                          <p className="text-[9px] font-bold uppercase tracking-[0.09em] text-slate-400">
                            Bonus Entries
                          </p>
                        </div>
                      </div>
                      <p className="mt-2 text-[10px] leading-4 text-slate-400">
                        Los Bonus Entries aumentan tus oportunidades, pero no cuentan para completar la meta.
                      </p>
                    </div>

                    {drop.draw && (
                      <div
                        className={`mt-4 rounded-xl border p-3 sm:mt-5 sm:rounded-2xl sm:p-4 ${
                          isWinner
                            ? "border-emerald-300 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                            : "border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/[0.03]"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {isWinner ? (
                            <Award className="h-5 w-5 text-emerald-600" />
                          ) : (
                            <CheckCircle2 className="h-5 w-5 text-slate-400" />
                          )}
                          <p className="text-xs font-black text-slate-900 dark:text-white">
                            {isWinner
                              ? "¡Una de tus entradas resultó ganadora!"
                              : "Resultado publicado"}
                          </p>
                        </div>
                        <p className="mt-2 font-mono text-xs font-bold text-slate-500">
                          Entrada ganadora: {drop.draw.winnerEntryCode}
                        </p>
                      </div>
                    )}

                    {isOpen ? (
                      <div className="mt-3 grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:mt-5">
                      <ActionButton
                        type="button"
                        disabled={
                          !snapshotReady || gate.busy !== null || !isOpen ||
                          !availablePass ||
                          assigningDropId !== null ||
                          assigningCreditDropId !== null
                        }
                        onClick={() => void assignPass(drop.id)}
                        tone="brand"
                        busy={assigningDropId === drop.id}
                        className="w-full px-2.5 text-xs sm:px-4"
                      >
                        {assigningDropId === drop.id ? (
                          <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />
                        ) : isOpen ? (
                          <Ticket aria-hidden="true" className="h-4 w-4 shrink-0" />
                        ) : (
                          <LockKeyhole aria-hidden="true" className="h-4 w-4 shrink-0" />
                        )}
                        {isOpen
                          ? availablePass
                            ? "Asignar 1 Drop Pass"
                            : "Sin Pass disponibles"
                          : "Asignación cerrada"}
                      </ActionButton>
                      <ActionButton
                        type="button"
                        disabled={
                          !snapshotReady || gate.busy !== null || !isOpen ||
                          data.bonusCreditBalance < 1 ||
                          assigningCreditDropId !== null ||
                          assigningDropId !== null
                        }
                        onClick={() => void assignCredit(drop.id)}
                        tone="reward"
                        busy={assigningCreditDropId === drop.id}
                        className="w-full px-2.5 text-xs sm:px-4"
                      >
                        {assigningCreditDropId === drop.id ? (
                          <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />
                        ) : isOpen ? (
                          <Coins aria-hidden="true" className="h-4 w-4 shrink-0" />
                        ) : (
                          <LockKeyhole aria-hidden="true" className="h-4 w-4 shrink-0" />
                        )}
                        {isOpen
                          ? data.bonusCreditBalance > 0
                            ? "Asignar 1 Bonus Credit"
                            : "Sin Bonus Credits"
                          : "Asignación cerrada"}
                      </ActionButton>
                      </div>
                    ) : (
                      <div className="mt-3 flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[11px] font-black text-slate-500 dark:border-white/10 dark:bg-white/[0.03] sm:mt-5">
                        <LockKeyhole className="h-4 w-4" />
                        Participación cerrada
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section
        className={
          (mobileSection === "activity" ? "grid" : "hidden") +
          " gap-3 sm:gap-4 lg:grid lg:grid-cols-2"
        }
      >
        <div className="rounded-[1.35rem] border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1421] sm:rounded-[1.75rem] sm:p-6">
          <div className="flex items-center gap-2">
            <Ticket className="h-5 w-5 text-[#DA1A21]" />
            <h2 className="font-black text-slate-950 dark:text-white">
              Historial de Drop Passes
            </h2>
          </div>
          <div className="mt-3 max-h-[26rem] space-y-2 overflow-y-auto pr-0.5 sm:mt-4 sm:max-h-none sm:overflow-visible sm:pr-0">
            {data.passes.length === 0 ? (
              <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-500 dark:bg-white/[0.03]">
                Aún no tienes pases. Se generan automáticamente desde compras
                elegibles pagadas.
              </p>
            ) : (
              data.passes.map((pass) => (
                <div
                  key={pass.id}
                  className="rounded-2xl border border-slate-100 p-4 dark:border-white/5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-black text-slate-800 dark:text-slate-100">
                      {pass.code}
                    </span>
                    <span
                      className={`rounded-full px-2 py-1 text-[9px] font-black uppercase ${
                        pass.status === "available"
                          ? "bg-emerald-500/10 text-emerald-600"
                          : "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-300"
                      }`}
                    >
                      {pass.status === "available" ? "Disponible" : "Asignado"}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    {pass.drop
                      ? `${pass.drop.title} · ${pass.drop.prizeLabel}`
                      : `Generado ${formatDate(pass.earnedAt)}`}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-[1.35rem] border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1421] sm:rounded-[1.75rem] sm:p-6">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-500" />
            <h2 className="font-black text-slate-950 dark:text-white">
              Bonus Entries
            </h2>
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            Son entradas promocionales adicionales. Aumentan tus oportunidades,
            pero nunca cuentan para completar la meta pagada del Drop.
          </p>
          <div className="mt-3 max-h-[26rem] space-y-2 overflow-y-auto pr-0.5 sm:mt-4 sm:max-h-none sm:overflow-visible sm:pr-0">
            {data.bonusEntries.length === 0 ? (
              <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-500 dark:bg-white/[0.03]">
                No tienes Bonus Entries activos.
              </p>
            ) : (
              data.bonusEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-2xl border border-amber-200/60 bg-amber-50/40 p-4 dark:border-amber-500/15 dark:bg-amber-500/[0.04]"
                >
                  <p className="font-mono text-xs font-black text-slate-800 dark:text-slate-100">
                    {entry.code}
                  </p>
                  <p className="mt-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                    {entry.drop.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{entry.reason}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
