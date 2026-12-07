import { useState, useCallback, useRef } from "react";
import { statsService } from "../_services/domains/stats.service";
import { AdminStats, ScanEvent, UserAdmin, OrganizationAdmin } from "../_types/admin";
import { toast } from "sonner";

export function useAdminStats() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const inFlight = useRef(false);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [recentScans, setRecentScans] = useState<ScanEvent[]>([]);
  const [recentUsers, setRecentUsers] = useState<UserAdmin[]>([]);
  const [recentOrgs, setRecentOrgs] = useState<OrganizationAdmin[]>([]);

  const loadStats = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError(false);
    try {
      const data = await statsService.getDashboardStats();
      setStats(data.stats);
      setRecentScans(data.recentScans);
      setRecentUsers(data.recentUsers);
      setRecentOrgs(data.recentOrgs);
    } catch (error: unknown) {
      setError(true);
      toast.error(error instanceof Error ? error.message : "Error al cargar estadísticas del sistema");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  return {
    loading,
    error,
    stats,
    recentScans,
    recentUsers,
    recentOrgs,
    loadStats
  };
}
