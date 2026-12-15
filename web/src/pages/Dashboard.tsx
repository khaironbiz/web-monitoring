import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { onValue, ref } from 'firebase/database';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Gauge,
  Globe,
  Plus,
  Search,
  XCircle,
} from 'lucide-react';
import { db } from '../firebase';
import { StatusBadge } from '../components/StatusBadge';
import {
  formatDateTimeWIB,
  formatRelativeTime,
  formatResponseTime,
} from '../utils/format';
import type { CurrentStatus, Owner, Website } from '../types';

type StatusFilter = 'all' | 'up' | 'down';

export function Dashboard() {
  const [websites, setWebsites] = useState<Website[]>([]);
  const [ownersMap, setOwnersMap] = useState<Record<string, Owner>>({});
  const [statusMap, setStatusMap] = useState<Record<string, CurrentStatus>>({});
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    let loadedWeb = false;
    let loadedStatus = false;

    const markReady = () => {
      if (loadedWeb && loadedStatus) {
        setLoading(false);
      }
    };

    const unsubWeb = onValue(ref(db, 'websites'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Website, 'id'>>;
      const list: Website[] = Object.entries(data)
        .map(([id, item]) => ({ id, ...item }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      setWebsites(list);
      loadedWeb = true;
      markReady();
    });

    const unsubOwners = onValue(ref(db, 'owners'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Owner, 'id'>>;
      const mapped: Record<string, Owner> = {};
      for (const [id, item] of Object.entries(data)) {
        mapped[id] = { id, ...item };
      }
      setOwnersMap(mapped);
    });

    const unsubStatus = onValue(ref(db, 'current_status'), (snap) => {
      const data = (snap.val() || {}) as Record<string, CurrentStatus>;
      setStatusMap(data);
      loadedStatus = true;
      markReady();
    });

    return () => {
      unsubWeb();
      unsubOwners();
      unsubStatus();
    };
  }, []);

  const activeWebsites = useMemo(
    () => websites.filter((site) => site.active),
    [websites]
  );

  const kpi = useMemo(() => {
    let upCount = 0;
    let downCount = 0;
    let responseSum = 0;
    let responseSamples = 0;

    for (const site of activeWebsites) {
      const st = statusMap[site.id];
      if (!st) continue;
      if (st.isUp) {
        upCount += 1;
      } else {
        downCount += 1;
      }
      if (typeof st.responseTimeMs === 'number' && st.responseTimeMs >= 0) {
        responseSum += st.responseTimeMs;
        responseSamples += 1;
      }
    }

    const avgResponseMs =
      responseSamples > 0 ? Math.round(responseSum / responseSamples) : null;

    return {
      totalActive: activeWebsites.length,
      totalAll: websites.length,
      upCount,
      downCount,
      avgResponseMs,
    };
  }, [activeWebsites, websites.length, statusMap]);

  const downWebsites = useMemo(
    () => activeWebsites.filter((site) => statusMap[site.id]?.isUp === false),
    [activeWebsites, statusMap]
  );

  const filteredWebsites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return activeWebsites
      .filter((site) => {
        const st = statusMap[site.id];
        if (statusFilter === 'up' && st?.isUp !== true) return false;
        if (statusFilter === 'down' && st?.isUp !== false) return false;

        if (!q) return true;
        const owner = ownersMap[site.ownerId];
        return (
          site.name.toLowerCase().includes(q) ||
          site.url.toLowerCase().includes(q) ||
          (owner?.name ?? '').toLowerCase().includes(q) ||
          (owner?.organization ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Prioritaskan website DOWN di bagian atas agar cepat ditangani
        const aDown = statusMap[a.id]?.isUp === false ? 0 : 1;
        const bDown = statusMap[b.id]?.isUp === false ? 0 : 1;
        if (aDown !== bDown) return aDown - bDown;
        return a.name.localeCompare(b.name);
      });
  }, [activeWebsites, statusMap, statusFilter, searchQuery, ownersMap]);

  const getHttpBadgeClass = (code?: number | null) => {
    if (!code) return 'bg-slate-100 text-slate-600 ring-slate-200';
    if (code >= 200 && code < 300) {
      return 'bg-emerald-50 text-emerald-700 ring-emerald-600/20';
    }
    if (code >= 300 && code < 500) {
      return 'bg-amber-50 text-amber-700 ring-amber-600/20';
    }
    return 'bg-rose-50 text-rose-700 ring-rose-600/20';
  };

  const getResponseColor = (ms?: number | null) => {
    if (ms === null || ms === undefined) return 'text-slate-400';
    if (ms < 500) return 'text-emerald-600';
    if (ms < 1500) return 'text-amber-600';
    return 'text-rose-600';
  };

  return (
    <div className="space-y-6">
      {/* Alert Banner jika ada website DOWN */}
      {downWebsites.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 px-5 py-4 text-rose-900 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-rose-100 p-2 text-rose-600 shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold">
                Perhatian: {downWebsites.length} layanan sedang mengalami gangguan (DOWN)
              </p>
              <p className="mt-0.5 text-xs text-rose-700">
                {downWebsites.map((s) => s.name).join(', ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('down')}
            className="shrink-0 self-start sm:self-center rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors cursor-pointer"
          >
            Tampilkan Layanan DOWN
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Website Aktif</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Globe className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {kpi.totalActive}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            dari {kpi.totalAll} total website terdaftar
          </p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Status UP (Normal)</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-emerald-600 tabular-nums">
            {kpi.upCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {kpi.totalActive > 0
              ? `${Math.round((kpi.upCount / kpi.totalActive) * 100)}% layanan berjalan optimal`
              : 'Belum ada layanan aktif'}
          </p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Status DOWN (Gangguan)</p>
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                kpi.downCount > 0
                  ? 'bg-rose-100 text-rose-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              <XCircle className="h-4 w-4" />
            </div>
          </div>
          <p
            className={`mt-3 text-3xl font-bold tracking-tight tabular-nums ${
              kpi.downCount > 0 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            {kpi.downCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {kpi.downCount > 0
              ? 'Memerlukan pengecekan segera'
              : 'Tidak ada gangguan terdeteksi'}
          </p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Rata-rata Response Time</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <Gauge className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {kpi.avgResponseMs !== null ? `${kpi.avgResponseMs}` : '—'}
            {kpi.avgResponseMs !== null && (
              <span className="ml-1 text-base font-medium text-slate-400">ms</span>
            )}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Berdasarkan pengecekan terakhir
          </p>
        </div>
      </div>

      {/* Filter Bar & Status Table */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-slate-200/80 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          {/* Segmented Status Filter */}
          <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start">
            {(
              [
                { id: 'all', label: `Semua (${kpi.totalActive})` },
                { id: 'up', label: `UP (${kpi.upCount})` },
                { id: 'down', label: `DOWN (${kpi.downCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama website, URL, pemilik..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10 transition-all"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="text-xs text-slate-500">Menyinkronkan data real-time...</p>
          </div>
        ) : activeWebsites.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
              <Globe className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Belum ada website aktif yang dipantau
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Tambahkan website pertama Anda di menu Master Website agar sistem mulai
              memantau ketersediaannya setiap 10 menit.
            </p>
            <Link
              to="/websites"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors"
            >
              <Plus className="h-4 w-4" />
              Kelola Master Website
            </Link>
          </div>
        ) : filteredWebsites.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Tidak ada website yang sesuai dengan filter atau kata kunci pencarian.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 pl-6 pr-3">Nama Website</th>
                  <th className="px-3 py-3.5">URL</th>
                  <th className="px-3 py-3.5">Pemilik</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="px-3 py-3.5">HTTP</th>
                  <th className="px-3 py-3.5">Response Time</th>
                  <th className="py-3.5 pl-3 pr-6">Cek Terakhir (WIB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredWebsites.map((site) => {
                  const status = statusMap[site.id];
                  const owner = ownersMap[site.ownerId];
                  const isDown = status?.isUp === false;

                  return (
                    <tr
                      key={site.id}
                      className={`transition-colors ${
                        isDown ? 'bg-rose-50/35 hover:bg-rose-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-4 pl-6 pr-3">
                        <p className="font-semibold text-slate-900">{site.name}</p>
                        {isDown && status?.error && (
                          <p className="mt-0.5 text-xs text-rose-600 line-clamp-1">
                            {status.error}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-4">
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-mono text-xs text-indigo-600 hover:text-indigo-800 hover:underline max-w-[240px]"
                        >
                          <span className="truncate">{site.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </td>
                      <td className="px-3 py-4">
                        <p className="text-xs font-medium text-slate-800">
                          {owner?.name ?? 'Tidak terdaftar'}
                        </p>
                        {owner?.organization && (
                          <p className="text-[11px] text-slate-500">
                            {owner.organization}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-4">
                        <StatusBadge isUp={status?.isUp} />
                      </td>
                      <td className="px-3 py-4">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs font-medium ring-1 ring-inset tabular-nums ${getHttpBadgeClass(
                            status?.httpCode
                          )}`}
                        >
                          {status?.httpCode ?? (status ? 'ERR' : '—')}
                        </span>
                      </td>
                      <td className="px-3 py-4">
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${getResponseColor(
                            status?.responseTimeMs
                          )}`}
                        >
                          {formatResponseTime(status?.responseTimeMs)}
                        </span>
                      </td>
                      <td className="py-4 pl-3 pr-6">
                        <p className="text-xs font-medium text-slate-800 tabular-nums">
                          {formatDateTimeWIB(status?.lastChecked)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {formatRelativeTime(status?.lastChecked)}
                        </p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
