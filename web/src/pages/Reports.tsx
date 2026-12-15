import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  endAt,
  get,
  onValue,
  orderByKey,
  query,
  ref,
  startAt,
} from 'firebase/database';
import {
  Activity,
  BarChart3,
  Calendar,
  CalendarRange,
  Clock,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { db } from '../firebase';
import { useToast } from '../context/ToastContext';
import {
  downloadCsv,
  formatDurationMinutes,
  formatResponseTime,
  getDaysAgoWIB,
  getTodayWIB,
} from '../utils/format';
import type {
  Owner,
  Website,
  WebsiteLogsByDate,
  WebsiteReportRow,
} from '../types';

export function Reports() {
  const { showToast } = useToast();

  const [websites, setWebsites] = useState<Website[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [metaReady, setMetaReady] = useState(false);

  const [startDate, setStartDate] = useState<string>(() => getDaysAgoWIB(6));
  const [endDate, setEndDate] = useState<string>(() => getTodayWIB());
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>('all');

  const [rows, setRows] = useState<WebsiteReportRow[]>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  useEffect(() => {
    if (!db) {
      setMetaReady(true);
      return;
    }

    let gotWeb = false;
    let gotOwner = false;

    const unsubWeb = onValue(ref(db, 'websites'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Website, 'id'>>;
      setWebsites(
        Object.entries(data)
          .map(([id, item]) => ({ id, ...item }))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      gotWeb = true;
      if (gotWeb && gotOwner) setMetaReady(true);
    });

    const unsubOwners = onValue(ref(db, 'owners'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Owner, 'id'>>;
      setOwners(
        Object.entries(data)
          .map(([id, item]) => ({ id, ...item }))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      gotOwner = true;
      if (gotWeb && gotOwner) setMetaReady(true);
    });

    return () => {
      unsubWeb();
      unsubOwners();
    };
  }, []);

  const ownersMap = useMemo(() => {
    const map: Record<string, Owner> = {};
    for (const o of owners) map[o.id] = o;
    return map;
  }, [owners]);

  const fetchReport = useCallback(async () => {
    if (!db || !metaReady) return;
    if (startDate > endDate) {
      showToast('Tanggal mulai tidak boleh lebih besar dari tanggal selesai.', 'error');
      return;
    }

    const targetWebsites =
      selectedOwnerId === 'all'
        ? websites
        : websites.filter((w) => w.ownerId === selectedOwnerId);

    if (targetWebsites.length === 0) {
      setRows([]);
      return;
    }

    setLoadingReport(true);
    try {
      const results = await Promise.all(
        targetWebsites.map(async (site): Promise<WebsiteReportRow> => {
          const logsQuery = query(
            ref(db!, `logs/${site.id}`),
            orderByKey(),
            startAt(startDate),
            endAt(endDate)
          );
          const snap = await get(logsQuery);
          const logsByDate = (snap.val() || {}) as WebsiteLogsByDate;

          let totalChecks = 0;
          let upCount = 0;
          let downCount = 0;
          let responseSum = 0;
          let responseSamples = 0;

          for (const daily of Object.values(logsByDate)) {
            if (!daily || typeof daily !== 'object') continue;
            for (const entry of Object.values(daily)) {
              if (!entry || typeof entry !== 'object') continue;
              totalChecks += 1;
              if (entry.isUp) {
                upCount += 1;
              } else {
                downCount += 1;
              }
              if (
                typeof entry.responseTimeMs === 'number' &&
                entry.responseTimeMs >= 0
              ) {
                responseSum += entry.responseTimeMs;
                responseSamples += 1;
              }
            }
          }

          const owner = ownersMap[site.ownerId];
          const uptimePercent =
            totalChecks > 0
              ? Number(((upCount / totalChecks) * 100).toFixed(2))
              : null;
          const downtimeMinutes = downCount * 10;
          const avgResponseTimeMs =
            responseSamples > 0
              ? Math.round(responseSum / responseSamples)
              : null;

          return {
            websiteId: site.id,
            websiteName: site.name,
            url: site.url,
            ownerName: owner?.name ?? 'Tidak terdaftar',
            ownerOrganization: owner?.organization ?? '',
            totalChecks,
            upCount,
            downCount,
            uptimePercent,
            downtimeMinutes,
            avgResponseTimeMs,
          };
        })
      );

      setRows(results);
    } catch {
      showToast('Gagal memuat data log laporan dari database.', 'error');
    } finally {
      setLoadingReport(false);
    }
  }, [metaReady, startDate, endDate, selectedOwnerId, websites, ownersMap, showToast]);

  useEffect(() => {
    if (metaReady) {
      void fetchReport();
    }
  }, [metaReady, fetchReport]);

  const summary = useMemo(() => {
    let totalChecks = 0;
    let totalUp = 0;
    let totalDown = 0;

    for (const r of rows) {
      totalChecks += r.totalChecks;
      totalUp += r.upCount;
      totalDown += r.downCount;
    }

    const overallUptime =
      totalChecks > 0 ? ((totalUp / totalChecks) * 100).toFixed(2) : null;

    return {
      totalChecks,
      totalUp,
      totalDown,
      totalDowntimeMinutes: totalDown * 10,
      overallUptime,
    };
  }, [rows]);

  const applyPreset = (days: number) => {
    setStartDate(getDaysAgoWIB(days));
    setEndDate(getTodayWIB());
  };

  const handleExportCsv = () => {
    if (rows.length === 0) {
      showToast('Tidak ada data laporan untuk diekspor.', 'info');
      return;
    }

    const headers = [
      'Nama Website',
      'URL',
      'Pemilik',
      'Instansi/Divisi',
      'Periode Mulai',
      'Periode Selesai',
      'Total Pengecekan',
      'Total UP',
      'Total DOWN',
      'Uptime (%)',
      'Estimasi Downtime (Menit)',
      'Rata-rata Response Time (ms)',
    ];

    const csvRows = rows.map((r) => [
      r.websiteName,
      r.url,
      r.ownerName,
      r.ownerOrganization,
      startDate,
      endDate,
      r.totalChecks,
      r.upCount,
      r.downCount,
      r.uptimePercent !== null ? r.uptimePercent.toFixed(2) : '0.00',
      r.downtimeMinutes,
      r.avgResponseTimeMs !== null ? r.avgResponseTimeMs : '',
    ]);

    const filename = `laporan-uptime-${getTodayWIB()}.csv`;
    downloadCsv(filename, headers, csvRows);
    showToast(`Laporan berhasil diunduh (${filename}).`, 'success');
  };

  const getUptimeBarColor = (pct: number | null) => {
    if (pct === null) return 'bg-slate-300';
    if (pct >= 99.5) return 'bg-emerald-500';
    if (pct >= 95) return 'bg-amber-500';
    return 'bg-rose-500';
  };

  const getUptimeTextColor = (pct: number | null) => {
    if (pct === null) return 'text-slate-400';
    if (pct >= 99.5) return 'text-emerald-700';
    if (pct >= 95) return 'text-amber-700';
    return 'text-rose-700';
  };

  return (
    <div className="space-y-6">
      {/* Filter Card */}
      <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500 mr-1">Rentang Cepat:</span>
            {[
              { label: 'Hari Ini', days: 0 },
              { label: '7 Hari', days: 6 },
              { label: '14 Hari', days: 13 },
              { label: '30 Hari', days: 29 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset.days)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700 transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={rows.length === 0 || loadingReport}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Dari Tanggal
            </label>
            <div className="relative">
              <Calendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="date"
                value={startDate}
                max={endDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-3 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Sampai Tanggal
            </label>
            <div className="relative">
              <Calendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="date"
                value={endDate}
                min={startDate}
                max={getTodayWIB()}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-3 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Pemilik Website
            </label>
            <select
              value={selectedOwnerId}
              onChange={(e) => setSelectedOwnerId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            >
              <option value="all">Semua Pemilik</option>
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                  {owner.organization ? ` (${owner.organization})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void fetchReport()}
              disabled={loadingReport}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingReport ? 'animate-spin' : ''}`}
              />
              Muat Ulang Laporan
            </button>
          </div>
        </div>
      </div>

      {/* Summary KPI */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Uptime Keseluruhan</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {summary.overallUptime !== null ? `${summary.overallUptime}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Periode {startDate} s/d {endDate}
          </p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Pengecekan</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {summary.totalChecks.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.totalUp.toLocaleString('id-ID')} UP ·{' '}
            {summary.totalDown.toLocaleString('id-ID')} DOWN
          </p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">
              Total Estimasi Downtime
            </p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatDurationMinutes(summary.totalDowntimeMinutes)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Asumsi 10 menit per pengecekan DOWN
          </p>
        </div>
      </div>

      {/* Report Table */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-slate-200/80 overflow-hidden">
        {loadingReport ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="text-xs text-slate-500">Menghitung metrik uptime...</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
              <BarChart3 className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Belum ada data untuk filter ini
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Tambahkan website terlebih dahulu atau ubah filter pemilik dan rentang tanggal.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 pl-6 pr-3">Website</th>
                  <th className="px-3 py-3.5">Pemilik</th>
                  <th className="px-3 py-3.5 text-right">Total Cek</th>
                  <th className="px-3 py-3.5 text-right">UP / DOWN</th>
                  <th className="px-3 py-3.5">Persentase Uptime</th>
                  <th className="px-3 py-3.5 text-right">Est. Downtime</th>
                  <th className="py-3.5 pl-3 pr-6 text-right">Avg. Response</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {rows.map((row) => (
                  <tr
                    key={row.websiteId}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-4 pl-6 pr-3">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-slate-900">{row.websiteName}</p>
                        <Link
                          to={`/reports/annual?websiteId=${row.websiteId}`}
                          className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors"
                          title="Lihat laporan tahunan website ini"
                        >
                          <CalendarRange className="h-3 w-3" />
                          Tahunan
                        </Link>
                      </div>
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-indigo-600 hover:underline max-w-[240px]"
                      >
                        <span className="truncate">{row.url}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </td>
                    <td className="px-3 py-4">
                      <p className="text-xs font-medium text-slate-800">
                        {row.ownerName}
                      </p>
                      {row.ownerOrganization && (
                        <p className="text-[11px] text-slate-500">
                          {row.ownerOrganization}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-4 text-right font-mono text-xs font-medium text-slate-700 tabular-nums">
                      {row.totalChecks.toLocaleString('id-ID')}
                    </td>
                    <td className="px-3 py-4 text-right font-mono text-xs tabular-nums">
                      <span className="font-semibold text-emerald-600">
                        {row.upCount}
                      </span>
                      <span className="mx-1 text-slate-300">/</span>
                      <span
                        className={`font-semibold ${
                          row.downCount > 0 ? 'text-rose-600' : 'text-slate-400'
                        }`}
                      >
                        {row.downCount}
                      </span>
                    </td>
                    <td className="px-3 py-4 min-w-[170px]">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span
                          className={`font-mono font-semibold tabular-nums ${getUptimeTextColor(
                            row.uptimePercent
                          )}`}
                        >
                          {row.uptimePercent !== null
                            ? `${row.uptimePercent.toFixed(2)}%`
                            : 'Belum ada log'}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${getUptimeBarColor(
                            row.uptimePercent
                          )}`}
                          style={{ width: `${row.uptimePercent ?? 0}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-4 text-right text-xs font-medium text-slate-700 tabular-nums">
                      {formatDurationMinutes(row.downtimeMinutes)}
                    </td>
                    <td className="py-4 pl-3 pr-6 text-right font-mono text-xs font-semibold text-slate-700 tabular-nums">
                      {formatResponseTime(row.avgResponseTimeMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
