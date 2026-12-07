"use client";

import { useState, useEffect, Suspense } from "react";
import { useSession } from "next-auth/react";
import { Search, Loader2, Activity } from "lucide-react";
import { getLegacyAdminTabTarget } from "@/lib/admin/operations-routing";

import { useAdminManager } from "./_hooks/useAdminManager";

import { DashboardSection } from "./_components/sections/DashboardSection";
import { ChipsSection } from "./_components/sections/ChipsSection";
import { UsersSection } from "./_components/sections/UsersSection";
import { OperationsCenterSection } from "./_components/sections/OperationsCenterSection";
import { AdminsSection } from "./_components/sections/AdminsSection";
import { SettingsSection } from "./_components/sections/SettingsSection";
import { SupportMessagesSection } from "./_components/sections/SupportMessagesSection";
import { DropsSection } from "./_components/sections/DropsSection";
import { RewardsSection } from "./_components/sections/RewardsSection";
import { useWalletActionGate } from "@/lib/drops/use-wallet-action-gate";

import { ChipDetailView } from "./_components/details/ChipDetail";
import { UserDetailView } from "./_components/details/UserDetail";

import { ComboSelectorModal } from "./_components/modals/ComboSelectorModal";

function formatDate(d: string) {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("es-PA", { day: "2-digit", month: "short", year: "numeric" });
}

function statusColor(s: string) {
  switch (s) {
    case "activated": return "bg-success/10 text-success";
    case "inventory": return "bg-blue-500/10 text-blue-600";
    case "sold": return "bg-amber-500/10 text-amber-600";
    case "suspended": return "bg-destructive/10 text-destructive";
    default: return "bg-muted text-muted-foreground";
  }
}

function serviceColor(s: string) {
  switch (s) {
    case "active": return "bg-success/10 text-success";
    case "limited": return "bg-orange-500/10 text-orange-600 dark:text-orange-400";
    case "suspended": return "bg-destructive/10 text-destructive";
    default: return "bg-muted text-muted-foreground";
  }
}

export default function AdminPage() {
  const { data: session, status: authStatus } = useSession();

  if (authStatus === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    );
  }

  const role = session?.user?.role;
  if (!session || (role !== "admin" && role !== "superadmin" && role !== "imprenta")) {
    return null;
  }

  return (
    <Suspense fallback={<div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
      <AdminDashboard />
    </Suspense>
  );
}

function AdminDropsWorkspace({ searchQuery }: { searchQuery: string }) {
  const gate = useWalletActionGate();
  return <div className="space-y-8"><RewardsSection gate={gate} /><DropsSection searchQuery={searchQuery} gate={gate} /></div>;
}

function AdminDashboard() {
  const admin = useAdminManager();
  const { setTab } = admin;
  const { data: session } = useSession();
  const role = session?.user?.role;
  const isPrintRole = role === "imprenta";
  const legacyOperationsTarget = getLegacyAdminTabTarget(admin.tab);
  const isOperationsTab = admin.tab === "inventory" || legacyOperationsTarget !== null;
  const operationsInitialTab = admin.tab === "inventory"
    ? admin.operations.tab
    : legacyOperationsTarget || "commercial";

  const dynamicLabels: Record<string, { title: string; placeholder: string }> = {
    dashboard: { title: "Dashboard", placeholder: "Buscar..." },
    users: { title: "Usuarios", placeholder: "Buscar por nombre o correo..." },
    chips: { title: "Identificadores", placeholder: "Buscar por código serial..." },
    inventory: { title: "Centro de Operaciones", placeholder: "Buscar pedido, unidad o despacho..." },
    support: { title: "Mensajes de soporte", placeholder: "Buscar nombre, correo, WhatsApp o mensaje..." },
    drops: { title: "Pre-Rescate Drops", placeholder: "Buscar Drop, premio o estado..." },
    admins: { title: "Administradores", placeholder: "Buscar administradores..." },
    settings: { title: "Ajustes", placeholder: "Buscar ajuste..." },
  };

  useEffect(() => {
    if (admin.tab === "empresas") {
      setTab("dashboard");
      return;
    }
    if (isPrintRole && admin.tab !== "inventory") {
      setTab("inventory");
    }
  }, [isPrintRole, admin.tab, setTab]);

  const currentTabInfo = dynamicLabels[isOperationsTab ? "inventory" : admin.tab] || {
    title: "Administración",
    placeholder: "Buscar...",
  };

  const headerWrapperClassName = "w-full px-3 py-4 sm:px-6 sm:py-5 relative z-10";
  const mainWrapperClassName = "w-full min-w-0 px-3 py-5 sm:px-6 sm:py-8";

  const [showComboModal, setShowComboModal] = useState(false);

  if (admin.chips.selectedChip) {
    return (
      <ChipDetailView
        chip={admin.chips.selectedChip}
        loading={admin.chips.loading}
        reactivating={admin.chips.creating}
        onBack={() => admin.chips.setSelectedChip(null)}
        onReactivate={admin.chips.reactivateChip}
        formatDate={formatDate}
        statusColor={statusColor}
        serviceColor={serviceColor}
      />
    );
  }

  if (admin.users.selectedUser) {
    return (
      <>
        <UserDetailView
          user={admin.users.selectedUser}
          onBack={() => admin.users.setSelectedUser(null)}
          onAction={admin.users.handleAdminAction}
          onRefresh={() => admin.users.reloadSelectedUser()}
          formatDate={formatDate}
          onViewInventory={(accId) => {
            admin.filters.setAccount(accId);
            admin.setTab("chips");
            admin.users.setSelectedUser(null);
          }}
          onOpenComboSelector={() => setShowComboModal(true)}
        />
        <ComboSelectorModal
          isOpen={showComboModal}
          onClose={() => setShowComboModal(false)}
          loading={admin.users.loading}
          currentCapacity={admin.users.selectedUser.account?.maxChipsAllocated || 0}
          onSubmit={(data) => {
            admin.users.handleAdminAction(admin.users.selectedUser!.id, "update-plan", data)
              .then(() => setShowComboModal(false));
          }}
        />
      </>
    );
  }

  const handleDeleteUser = async (userId: string, email: string) => {
    const ok = confirm(`¿Estás seguro de eliminar permanentemente a ${email}? Esta acción no se puede deshacer.`);
    if (!ok) return;
    return admin.users.handleAdminAction(userId, "delete-user", { email });
  };

  return (
    <div className="min-h-screen bg-background">
      {!isOperationsTab && (
        <div className="bg-card border-b border-border shadow-sm">
          <div className={headerWrapperClassName}>
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                {currentTabInfo.title}
              </h1>
              <div className="relative w-full md:w-72">
                <Search className="h-4 w-4 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  aria-label={`Buscar en ${currentTabInfo.title}`}
                  placeholder={currentTabInfo.placeholder}
                  value={admin.search.query}
                  className="min-h-11 w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:focus-visible:outline-sky-300"
                  onChange={(e) => admin.search.setQuery(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <div className={mainWrapperClassName}>
        <div className="min-h-[60vh]">
          {admin.tab === "dashboard" && (
            <DashboardSection
              stats={admin.stats.stats}
              recentScans={admin.stats.recentScans}
              recentUsers={admin.stats.recentUsers}
              loading={admin.stats.loading}
              error={admin.stats.error}
              loadData={admin.stats.loadStats}
              loadChipDetail={admin.chips.loadChipDetail}
              setSelectedUser={admin.users.setSelectedUser}
              loadUsers={admin.users.loadUsers}
              setTab={admin.setTab}
            />
          )}

          {admin.tab === "chips" && (
            <ChipsSection
              chips={admin.chips.chips}
              total={admin.chips.total}
              loading={admin.chips.loading}
              searchQuery={admin.search.query}
              setSearchQuery={admin.search.setQuery}
              statusFilter={admin.filters.status}
              setStatusFilter={admin.filters.setStatus}
              serviceFilter={admin.filters.service}
              setServiceFilter={admin.filters.setService}
              accountFilter={admin.filters.account}
              setAccountFilter={admin.filters.setAccount}
              loadChips={() => admin.chips.loadChips()}
              loadChipDetail={admin.chips.loadChipDetail}
              handleDeleteChip={admin.chips.deleteChip}
            />
          )}

          {admin.tab === "users" && (
            <UsersSection
              users={admin.users.users}
              total={admin.users.total}
              loading={admin.users.loading}
              searchQuery={admin.search.query}
              setSearchQuery={admin.search.setQuery}
              loadUsers={() => admin.users.loadUsers()}
              setSelectedUser={admin.users.setSelectedUser}
              handleDeleteUser={handleDeleteUser}
              setTab={admin.setTab}
            />
          )}

          {isOperationsTab && (
            <OperationsCenterSection
              role={role}
              initialTab={operationsInitialTab}
            />
          )}

          {admin.tab === "support" && (
            <SupportMessagesSection searchQuery={admin.search.query} />
          )}

          {admin.tab === "drops" && (
            <AdminDropsWorkspace searchQuery={admin.search.query} />
          )}

          {admin.tab === "admins" && (
            <AdminsSection
              admins={admin.users.adminUsers}
              loading={admin.users.loading}
              creating={admin.users.creating}
              loadAdmins={() => admin.users.loadAdminAccounts()}
              onCreateAdmin={admin.users.createAdmin}
              onUpdateAdmin={admin.users.updateAdmin}
              onDeleteAdmin={admin.users.deleteAdmin}
            />
          )}

          {admin.tab === "settings" && <SettingsSection />}

          {!["dashboard", "chips", "users", "inventory", "support", "drops", "admins", "pedidos", "tienda", "settings"].includes(admin.tab) && (
            <div className="flex flex-col items-center justify-center py-20 text-slate-300">
              <Activity className="h-10 w-10 opacity-20 mb-4" />
              <p className="text-xs font-black uppercase tracking-widest">Módulo en mantenimiento.</p>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
