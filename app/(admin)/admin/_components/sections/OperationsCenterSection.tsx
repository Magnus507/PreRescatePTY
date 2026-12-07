"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Boxes, Factory, History, RefreshCw, RotateCcw, ShoppingCart, Truck } from "lucide-react";
import { buildAdminOperationsUrl, parseOperationsTab, type OperationsTab } from "@/lib/admin/operations-routing";
import { ActionButton } from "@/components/ui/action-button";
import DirectProductionSection from "./DirectProductionSection";
import DirectInventorySection from "./DirectInventorySection";
import { DirectDispatchSection } from "./DirectDispatchSection";
import { DirectPostSaleSection } from "./DirectPostSaleSection";
import { HistorySection } from "./HistorySection";
import { PedidosSection } from "./PedidosSection";

interface OperationsCenterSectionProps {
  role?: string;
  initialTab?: OperationsTab;
  onTabChange?: (tab: OperationsTab) => void;
}

interface OperationsDashboard {
  commercial: { totalCommercialOrders: number; activePedidosOrders: number; commercialPaid: number };
  production: { totalProductionOrders: number; productionDraft: number; productionStarted: number; productionActive: number; productionCompleted: number };
  physicalUnits: { total: number; available: number; reserved: number; qaPending: number; qaFailed: number; dispatched: number; delivered: number; activated: number };
  dispatch: { totalDispatches: number; dispatchActive: number; dispatchReserved: number; dispatchDispatched: number; dispatchDelivered: number; deliveredPendingActivation: number };
  warranties: { warrantiesClaimOpen: number };
  replacements: { replacementsApproved: number };
  returns: { returnsReceived: number };
}

const TABS: Array<{ id: OperationsTab; label: string; icon: React.ElementType; iconClass: string }> = [
  { id: "commercial", label: "Pedidos", icon: ShoppingCart, iconClass: "bg-blue-100 text-blue-700" },
  { id: "production", label: "Producción", icon: Factory, iconClass: "bg-violet-100 text-violet-700" },
  { id: "inventory", label: "Inventario", icon: Boxes, iconClass: "bg-emerald-100 text-emerald-700" },
  { id: "dispatch", label: "Despachos", icon: Truck, iconClass: "bg-cyan-100 text-cyan-700" },
  { id: "postsales", label: "Postventa", icon: RotateCcw, iconClass: "bg-amber-100 text-amber-800" },
  { id: "history", label: "Historial", icon: History, iconClass: "bg-slate-200 text-slate-700" },
];

function compactNumber(value: number | null | undefined) {
  return new Intl.NumberFormat("es-PA", { maximumFractionDigits: 0 }).format(Number(value) || 0);
}

export function OperationsCenterSection({ role, initialTab = "commercial", onTabChange }: OperationsCenterSectionProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const adminTab = searchParams.get("tab") || "dashboard";
  const activeTab = adminTab === "inventory" ? parseOperationsTab(searchParams.get("op")) : initialTab;
  const [dashboard, setDashboard] = useState<OperationsDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const inFlight = useRef(false);
  const [historyResetKey, setHistoryResetKey] = useState(0);
  const shouldRender = adminTab === "inventory" || adminTab === "pedidos" || adminTab === "tienda";

  const loadDashboard = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      const res = await fetch(`/api/admin/operations/dashboard?_t=${Date.now()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo cargar operaciones");
      if (!data.dashboard) throw new Error("Resumen de operaciones no disponible");
      setDashboard(data.dashboard);
      setLoadError(false);
    } catch (error) {
      setLoadError(true);
      console.error("OPERATIONS_DASHBOARD_LOAD_ERROR", error);
    } finally {
      inFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!shouldRender) return;
    void loadDashboard();
    const refreshVisible = () => {
      if (document.visibilityState === "visible") void loadDashboard({ silent: true });
    };
    const interval = window.setInterval(refreshVisible, 15_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [loadDashboard, shouldRender]);

  const changeTab = useCallback((tab: OperationsTab) => {
    onTabChange?.(tab);
    router.push(buildAdminOperationsUrl(tab, searchParams.get("q")));
  }, [onTabChange, router, searchParams]);

  const postSalesOpen = useMemo(() => (dashboard?.warranties.warrantiesClaimOpen || 0) + (dashboard?.replacements.replacementsApproved || 0) + (dashboard?.returns.returnsReceived || 0), [dashboard]);

  const metrics = useMemo<Record<OperationsTab, { value: number; attention: number }>>(() => ({
    commercial: { value: dashboard?.commercial.activePedidosOrders || 0, attention: dashboard?.commercial.activePedidosOrders || 0 },
    production: { value: dashboard?.production.productionActive || 0, attention: dashboard?.production.productionActive || 0 },
    inventory: { value: dashboard?.physicalUnits.available || 0, attention: (dashboard?.physicalUnits.qaPending || 0) + (dashboard?.physicalUnits.qaFailed || 0) },
    dispatch: { value: dashboard?.dispatch.dispatchActive || 0, attention: dashboard?.dispatch.deliveredPendingActivation || 0 },
    postsales: { value: postSalesOpen, attention: postSalesOpen },
    history: { value: dashboard?.physicalUnits.delivered || 0, attention: 0 },
  }), [dashboard, postSalesOpen]);

  if (!shouldRender) return null;

  const renderContent = () => {
    if (activeTab === "commercial") return <PedidosSection />;
    if (activeTab === "production") return <DirectProductionSection />;
    if (activeTab === "inventory") return <DirectInventorySection />;
    if (activeTab === "dispatch") return <DirectDispatchSection />;
    if (activeTab === "postsales") return <DirectPostSaleSection />;
    return (
      <div className="space-y-3">
        <ActionButton tone="neutral" onClick={() => setHistoryResetKey((current) => current + 1)}>
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Volver al historial
        </ActionButton>
        <HistorySection key={historyResetKey} />
      </div>
    );
  };

  return (
    <div className="min-w-0 space-y-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
      <section aria-labelledby="operations-center-heading" className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-4 sm:px-5">
          <div className="min-w-0">
            <h2 id="operations-center-heading" className="text-lg font-bold tracking-tight sm:text-xl">Centro de Operaciones</h2>
            <p className="mt-1 text-sm text-muted-foreground">Pedidos, producción, inventario y seguimiento.</p>
          </div>
          <ActionButton tone="neutral" onClick={() => loadDashboard({ silent: true })} busy={loading || refreshing} aria-label="Actualizar resumen de operaciones">
            <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading || refreshing ? "motion-safe:animate-spin" : ""}`} />
            {loading || refreshing ? "Actualizando…" : "Actualizar"}
          </ActionButton>
        </div>
        {loadError && (
          <div role="status" className="mx-3 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 sm:mx-5">
            {dashboard ? "No se pudo actualizar el resumen. Se muestran los últimos datos disponibles." : "Resumen no disponible. Puedes volver a intentar la consulta."}
          </div>
        )}
        <nav aria-label="Módulos del Centro de Operaciones" className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 xl:grid-cols-6 sm:p-5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const metric = metrics[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? "page" : undefined}
                aria-label={tab.label}
                onClick={() => changeTab(tab.id)}
                className={`flex min-h-[100px] min-w-0 flex-col gap-2 rounded-xl border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-sky-300 motion-reduce:transition-none ${active ? "border-primary bg-primary/5 ring-1 ring-primary/40" : "border-border bg-background hover:bg-muted"}`}
              >
                <span className="flex w-full items-center justify-between gap-1">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tab.iconClass}`}>
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  {dashboard && metric.attention > 0 && (
                    <span className="rounded-lg bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200" title={`${metric.attention} pendientes o en curso`}>{metric.attention}</span>
                  )}
                </span>
                <span className="text-xl font-bold tabular-nums tracking-tight text-foreground">{dashboard ? compactNumber(metric.value) : "—"}</span>
                <span className="text-sm font-medium leading-tight text-foreground break-words">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </section>
      <div aria-label={TABS.find((tab) => tab.id === activeTab)?.label} role="region" className="min-w-0">{renderContent()}</div>
      {role === "imprenta" && <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-medium text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200">Vista de imprenta</div>}
    </div>
  );
}
