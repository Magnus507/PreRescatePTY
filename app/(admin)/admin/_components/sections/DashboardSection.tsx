import { Activity, Clock, Cpu, RefreshCw, Users, Zap, ShieldCheck, ChevronRight, AlertCircle, Package, ShoppingCart, CheckCircle2, Eye, TrendingUp } from "lucide-react";
import { UserAdmin, AdminStats, ScanEvent } from "../../_types/admin";
import { AdminTab } from "../../_hooks/useAdminManager";
import { ActionButton } from "@/components/ui/action-button";
import { DashboardMetric, DashboardAttention } from "@/components/ui/dashboard-metric";

// ─── Reusable Components ────────────────────────────────────────────────────

function HardwareBar({ totalChips, activated, inventory, sold, suspended }: {
  totalChips: number; activated: number; inventory: number; sold: number; suspended: number;
}) {
  const safeTotal = totalChips || 1;
  return (
    <div className="p-6 rounded-[1.5rem] bg-white dark:bg-slate-900 border border-border shadow-sm">
      <div className="flex items-center justify-between mb-6">
        <div>
          <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-1">Distribución de Hardware</p>
          <p className="text-3xl font-black tracking-tighter">{totalChips.toLocaleString()} <span className="text-sm font-bold text-slate-400">Chips Totales</span></p>
        </div>
      </div>
      <div className="h-4 w-full bg-slate-100 dark:bg-slate-800 rounded-full flex overflow-hidden mb-4">
        <div className="bg-emerald-500 h-full transition-all" style={{ width: `${(activated / safeTotal) * 100}%` }} title={`Activos: ${activated}`} />
        <div className="bg-amber-500 h-full transition-all" style={{ width: `${(sold / safeTotal) * 100}%` }} title={`Vendidos: ${sold}`} />
        <div className="bg-blue-500 h-full transition-all" style={{ width: `${(inventory / safeTotal) * 100}%` }} title={`Inventario: ${inventory}`} />
        <div className="bg-red-500 h-full transition-all" style={{ width: `${(suspended / safeTotal) * 100}%` }} title={`Suspendidos: ${suspended}`} />
      </div>
      <div className="flex flex-wrap items-center gap-5 text-[10px] font-black uppercase tracking-widest">
        <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-emerald-500"/><span className="text-emerald-700">{activated} Activos</span></div>
        <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-amber-500"/><span className="text-amber-700">{sold} Vendidos</span></div>
        <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-blue-500"/><span className="text-blue-700">{inventory} Inventario</span></div>
        <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-red-500"/><span className="text-red-700">{suspended} Suspendidos</span></div>
      </div>
    </div>
  );
}

function QuickLink({ label, icon: Icon, tab, setTab }: { label: string; icon: React.ElementType; tab: AdminTab; setTab: (t: AdminTab) => void }) {
  return (
    <ActionButton tone="neutral"
      onClick={() => setTab(tab)}
      className="min-w-0 justify-start gap-3 p-3 text-left group"
    >
      <span className="h-10 w-10 shrink-0 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center group-hover:bg-primary/10 transition-colors">
        <Icon aria-hidden="true" className="h-5 w-5 text-slate-500 group-hover:text-primary transition-colors" />
      </span>
      <span className="text-sm font-semibold text-foreground break-words">{label}</span>
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 ml-auto group-hover:text-primary group-hover:translate-x-1 transition-all" />
    </ActionButton>
  );
}

function formatDate(d: string) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("es-PA", { day: "2-digit", month: "short", year: "numeric" });
}

// ─── Main Component ─────────────────────────────────────────────────────────

interface DashboardSectionProps {
  stats: AdminStats | null;
  recentScans?: ScanEvent[];
  recentUsers: UserAdmin[];
  loading: boolean;
  error?: boolean;
  loadData: () => void;
  setSelectedUser: (u: UserAdmin | null) => void;
  loadUsers: () => void;
  loadChipDetail?: (id: string) => void;
  setTab: (t: AdminTab) => void;
}

export function DashboardSection({ 
  stats, 
  recentUsers, 
  loading, 
  error = false,
  loadData, 
  setSelectedUser,
  loadUsers,
  setTab
}: DashboardSectionProps) {
  if (!stats) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-border bg-card px-4 py-16 text-center">
        {loading ? (
          <div role="status" className="flex items-center gap-3 text-sm text-muted-foreground">
            <RefreshCw aria-hidden="true" className="h-5 w-5 motion-safe:animate-spin" /> Cargando estadísticas…
          </div>
        ) : (
          <>
            <p className="font-semibold text-foreground">Estadísticas no disponibles</p>
            <p className="text-sm text-muted-foreground">Vuelve a intentar la consulta.</p>
            <ActionButton tone="neutral" onClick={loadData}>Reintentar</ActionButton>
          </>
        )}
      </div>
    );
  }

  const eco = stats.ecosystem;
  const comm = stats.commerce;
  const mov = stats.movement;
  const p = stats.productivity;

  const pendingAttention = comm.paymentsUnderReview;

  return (
    <div className="space-y-7 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500">
      {/* ─── Header ──────────────────────────────────────────────────── */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            <span className="text-[#dc2626]">Pre</span>{" "}
            <span className="text-slate-900 dark:text-white">Rescue</span>{" "}
            <span className="text-[#dc2626]">ID</span>
          </h2>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Resumen de actividad y operación del ecosistema</p>
        </div>
        <div className="flex items-center gap-3">
          <ActionButton tone="neutral" onClick={loadData} busy={loading}>
            <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? "motion-safe:animate-spin" : ""}`} /> {loading ? "Actualizando…" : "Actualizar"}
          </ActionButton>
        </div>
      </div>

      {error && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          No se pudieron actualizar las estadísticas. Se muestran los últimos datos disponibles.
        </div>
      )}

      {/* ─── A. Centro de Alertas ────────────────────────────────────── */}
      <div>
        <h2 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
          <AlertCircle className="h-4 w-4" /> Centro de Alertas
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <DashboardAttention
            label="Pagos por revisar"
            value={pendingAttention}
            icon={ShoppingCart}
            tone="warning"
            onClick={() => setTab("pedidos")}
            actionLabel="Ir a Pedidos"
            subtitle="Pagos pendientes de revisión"
            attention={pendingAttention > 0}
          />
          <DashboardAttention
            label="Pedidos en producción"
            value={comm.ordersProcessing}
            icon={Package}
            tone="reward"
            onClick={() => setTab("pedidos")}
            actionLabel="Ir a Pedidos"
            subtitle="Pedidos actualmente en producción"
          />
          <DashboardAttention
            label="Chips disponibles"
            value={stats.chipsByStatus.inventory}
            icon={Cpu}
            tone={stats.chipsByStatus.inventory === 0 ? "warning" : "success"}
            onClick={() => setTab("inventory")}
            actionLabel="Ir a Inventario"
            subtitle="Existencias disponibles"
            attention={stats.chipsByStatus.inventory === 0}
            warningLabel="Sin existencias"
          />
        </div>
      </div>

      {/* ─── B. Salud del Ecosistema ─────────────────────────────────── */}
      <div>
        <h2 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
          <Users className="h-4 w-4" /> Salud del Ecosistema
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <DashboardMetric label="Usuarios totales" value={stats.totalUsers} icon={Users} tone="info"
            sublabel={`${eco.usersActive} activos / ${eco.usersBlocked} bloqueados`} />
          <DashboardMetric label="Perfiles registrados" value={stats.totalProfiles} icon={ShieldCheck} tone="reward"
            sublabel={`${eco.profilesWithoutChip} sin chip`} />
          <DashboardMetric label="Chips activos" value={stats.chipsByStatus.activated} icon={Cpu} tone="success"
            sublabel={`${stats.chipsByStatus.inventory} en inventario`} />
        </div>
      </div>

      {/* ─── C. Hardware ─────────────────────────────────────────────── */}
      <HardwareBar
        totalChips={stats.totalChips}
        activated={stats.chipsByStatus.activated}
        inventory={stats.chipsByStatus.inventory}
        sold={stats.chipsByStatus.sold}
        suspended={stats.chipsByStatus.suspended}
      />

      {/* ─── D. Operación Comercial ──────────────────────────────────── */}
      <div>
        <h2 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
          <Activity className="h-4 w-4" /> Operación Comercial
        </h2>
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 xl:grid-cols-5 gap-3">
          <DashboardMetric label="Pendientes" value={p.pendingOrders} icon={Clock} tone="warning" />
          <DashboardMetric label="En revisión" value={comm.paymentsUnderReview} icon={Eye} tone="info" />
          <DashboardMetric label="En producción" value={comm.ordersProcessing} icon={Package} tone="reward" />
          <DashboardMetric label="Enviados" value={comm.ordersShipped} icon={Zap} tone="info" />
          <DashboardMetric label="Completados" value={comm.ordersCompleted} icon={CheckCircle2} tone="success" />
        </div>
      </div>

      {/* ─── F. Movimiento ───────────────────────────────────────────── */}
      <div>
        <h2 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
          <TrendingUp className="h-4 w-4" /> Movimiento
        </h2>
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 lg:grid-cols-4 gap-3">
          <DashboardMetric label="Pedidos hoy" value={comm.ordersToday} icon={ShoppingCart} tone="info" />
          <DashboardMetric label="Pedidos este mes" value={comm.ordersThisMonth} icon={Package} tone="reward" />
          <DashboardMetric label="Usuarios nuevos hoy" value={mov.newUsersToday} icon={Users} tone="success" />
          <DashboardMetric label="Activaciones este mes" value={mov.activationsThisMonth} icon={Zap} tone="warning" />
        </div>
      </div>

      {/* ─── G. Accesos Directos ─────────────────────────────────────── */}
      <div>
        <h2 className="text-sm font-semibold text-foreground mb-4">Accesos Directos</h2>
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 lg:grid-cols-4 gap-3">
          <QuickLink label="Pedidos" icon={ShoppingCart} tab="pedidos" setTab={setTab} />
          <QuickLink label="Inventario" icon={Package} tab="inventory" setTab={setTab} />
          <QuickLink label="Productos" icon={Zap} tab="tienda" setTab={setTab} />
          <QuickLink label="Usuarios" icon={Users} tab="users" setTab={setTab} />
        </div>
      </div>

      {/* ─── H. Nuevos Miembros Recientes ────────────────────────────── */}
      {recentUsers && recentUsers.length > 0 && (
        <div className="p-6 rounded-[1.5rem] border border-border bg-white dark:bg-slate-900 shadow-sm">
          <h3 className="text-sm font-black uppercase tracking-widest text-slate-400 mb-6 flex items-center justify-between">
            <span>Nuevos Miembros</span>
            <span className="h-2 w-2 bg-emerald-500 rounded-full animate-pulse" />
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {recentUsers.map((u) => (
              <ActionButton tone="neutral" key={u.id} onClick={() => { setSelectedUser(u); loadUsers(); }} className="min-w-0 justify-start p-3 text-left group">
                <span className="h-9 w-9 rounded-xl bg-white dark:bg-slate-700 shadow-sm flex items-center justify-center font-black text-xs text-primary group-hover:bg-primary group-hover:text-white transition-all shrink-0">
                  {u.email[0].toUpperCase()}
                </span>
                <span className="block overflow-hidden min-w-0">
                  <span className="block text-sm font-semibold truncate">{u.email}</span>
                  <span className="block text-xs text-muted-foreground">{formatDate(u.createdAt)}</span>
                </span>
              </ActionButton>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}