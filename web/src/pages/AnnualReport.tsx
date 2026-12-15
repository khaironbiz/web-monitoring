import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarRange,
  Download,
  ExternalLink,
  Globe,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { db } from '../firebase';
import { useToast } from '../context/ToastContext';
import { downloadCsv, getCurrentYearWIB } from '../utils/format';
import type {
  MonthlyReportRow,
  Owner,
  Website,
  WebsiteLogsByDate,
} from '../types';

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function createEmptyMonthlyRows(): MonthlyReportRow[] {
  return MONTH_NAMES.map((monthName, monthIndex) => ({
    monthIndex,
    monthName,
    upCount: 0,
    downCount: 0,
    totalChecks: 0,
    uptimePercent: null,
  }));
}

export function AnnualReport() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentYear = useMemo(() => getCurrentYearWIB(), []);

  const [websites, setWebsites] = useState<Website[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [metaReady, setMetaReady] = useState(false);

  const [selectedOwnerId, setSelectedOwnerId] = useState<string>(
    () => searchParams.get('ownerId') || ''
  );
  const [selectedWebsiteId, setSelectedWebsiteId] = useState<string>(
    () => searchParams.get('websiteId') || ''
  );
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const paramYear = Number(searchParams.get('year'));
    if (Number.isInteger(paramYear) && paramYear >= 2000 && paramYear <= currentYear + 1) {
      return paramYear;
    }
    return currentYear;
  });

  const [monthlyRows, setMonthlyRows] = useState<MonthlyReportRow[]>(() =>
    createEmptyMonthlyRows()
  );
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
      const list = Object.entries(data)
        .map(([id, item]) => ({ id, ...item }))
        .sort((a, b) => a.name.localeCompare(b.name));
      setWebsites(list);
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

  // Sinkronkan owner & website terpilih saat data dimuat atau query param berubah
  useEffect(() => {
    if (!metaReady) return;

    const paramWebsiteId = searchParams.get('websiteId');
    if (paramWebsiteId) {
      const targetSite = websites.find((w) => w.id === paramWebsiteId);
      if (targetSite) {
        if (selectedOwnerId !== targetSite.ownerId) {
          setSelectedOwnerId(targetSite.ownerId);
        }
        if (selectedWebsiteId !== targetSite.id) {
          setSelectedWebsiteId(targetSite.id);
        }
        return;
      }
    }

    const paramOwnerId = searchParams.get('ownerId');
    if (paramOwnerId && owners.some((o) => o.id === paramOwnerId)) {
      if (selectedOwnerId !== paramOwnerId) {
        setSelectedOwnerId(paramOwnerId);
      }
    }
  }, [metaReady, websites, owners, searchParams, selectedOwnerId, selectedWebsiteId]);

  const ownersMap = useMemo(() => {
    const map: Record<string, Owner> = {};
    for (const o of owners) map[o.id] = o;
    return map;
  }, [owners]);

  const websiteCountByOwner = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const w of websites) {
      counts[w.ownerId] = (counts[w.ownerId] || 0) + 1;
    }
    return counts;
  }, [websites]);

  const filteredWebsites = useMemo(() => {
    if (!selectedOwnerId) return [];
    return websites.filter((w) => w.ownerId === selectedOwnerId);
  }, [websites, selectedOwnerId]);

  const selectedWebsite = useMemo(
    () => filteredWebsites.find((w) => w.id === selectedWebsiteId) ?? null,
    [filteredWebsites, selectedWebsiteId]
  );

  const selectedOwner = selectedOwnerId ? ownersMap[selectedOwnerId] ?? null : null;

  const yearOptions = useMemo(() => {
    let minYear = currentYear - 4;
    if (selectedWebsite?.createdAt) {
      const createdYear = new Date(selectedWebsite.createdAt).getFullYear();
      if (createdYear >= 2000 && createdYear < minYear) {
        minYear = createdYear;
      }
    }
    const years: number[] = [];
    for (let y = currentYear; y >= minYear; y -= 1) {
      years.push(y);
    }
    return years;
  }, [currentYear, selectedWebsite]);

  const fetchAnnualReport = useCallback(async () => {
    if (!db || !metaReady || !selectedWebsiteId) {
      setMonthlyRows(createEmptyMonthlyRows());
      return;
    }

    setLoadingReport(true);
    try {
      const startKey = `${selectedYear}-01-01`;
      const endKey = `${selectedYear}-12-31`;

      const logsQuery = query(
        ref(db, `logs/${selectedWebsiteId}`),
        orderByKey(),
        startAt(startKey),
        endAt(endKey)
      );

      const snap = await get(logsQuery);
      const logsByDate = (snap.val() || {}) as WebsiteLogsByDate;

      const buckets = createEmptyMonthlyRows();
      const targetYearStr = String(selectedYear);

      for (const [dateKey, daily] of Object.entries(logsByDate)) {
        if (!daily || typeof daily !== 'object') continue;
        const parts = dateKey.split('-');
        if (parts.length < 2 || parts[0] !== targetYearStr) continue;

        const monthIndex = Number(parts[1]) - 1;
        if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
          continue;
        }

        const bucket = buckets[monthIndex];
        for (const entry of Object.values(daily)) {
          if (!entry || typeof entry !== 'object') continue;
          bucket.totalChecks += 1;
          if (entry.isUp) {
            bucket.upCount += 1;
          } else {
            bucket.downCount += 1;
          }
        }
      }

      for (const row of buckets) {
        row.uptimePercent =
          row.totalChecks > 0
            ? Number(((row.upCount / row.totalChecks) * 100).toFixed(2))
            : null;
      }

      setMonthlyRows(buckets);
    } catch {
      showToast('Gagal memuat data laporan tahunan dari database.', 'error');
    } finally {
      setLoadingReport(false);
    }
  }, [metaReady, selectedWebsiteId, selectedYear, showToast]);

  useEffect(() => {
    if (metaReady && selectedWebsiteId) {
      void fetchAnnualReport();
    } else if (!selectedWebsiteId) {
      setMonthlyRows(createEmptyMonthlyRows());
    }
  }, [metaReady, selectedWebsiteId, fetchAnnualReport]);

  const annualSummary = useMemo(() => {
    let totalUp = 0;
    let totalDown = 0;
    let totalChecks = 0;

    for (const row of monthlyRows) {
      totalUp += row.upCount;
      totalDown += row.downCount;
      totalChecks += row.totalChecks;
    }

    const uptimePercent =
      totalChecks > 0 ? Number(((totalUp / totalChecks) * 100).toFixed(2)) : null;

    return {
      totalUp,
      totalDown,
      totalChecks,
      uptimePercent,
    };
  }, [monthlyRows]);

  const handleOwnerChange = (ownerId: string) => {
    setSelectedOwnerId(ownerId);
    const ownerWebsites = ownerId
      ? websites.filter((w) => w.ownerId === ownerId)
      : [];
    const nextWebsiteId = ownerWebsites.length > 0 ? ownerWebsites[0].id : '';
    setSelectedWebsiteId(nextWebsiteId);

    const next = new URLSearchParams(searchParams);
    if (ownerId) {
      next.set('ownerId', ownerId);
    } else {
      next.delete('ownerId');
    }
    if (nextWebsiteId) {
      next.set('websiteId', nextWebsiteId);
    } else {
      next.delete('websiteId');
    }
    next.set('year', String(selectedYear));
    setSearchParams(next, { replace: true });
  };

  const handleWebsiteChange = (websiteId: string) => {
    setSelectedWebsiteId(websiteId);
    const next = new URLSearchParams(searchParams);
    if (selectedOwnerId) {
      next.set('ownerId', selectedOwnerId);
    }
    if (websiteId) {
      next.set('websiteId', websiteId);
    } else {
      next.delete('websiteId');
    }
    next.set('year', String(selectedYear));
    setSearchParams(next, { replace: true });
  };

  const handleYearChange = (year: number) => {
    setSelectedYear(year);
    const next = new URLSearchParams(searchParams);
    if (selectedOwnerId) {
      next.set('ownerId', selectedOwnerId);
    }
    if (selectedWebsiteId) {
      next.set('websiteId', selectedWebsiteId);
    }
    next.set('year', String(year));
    setSearchParams(next, { replace: true });
  };

  const handleExportCsv = () => {
    if (!selectedWebsite) {
      showToast('Pilih website terlebih dahulu.', 'info');
      return;
    }

    const headers = ['Bulan', 'Up', 'Down', 'Total', 'Persentase (%)'];
    const csvRows: Array<Array<string | number>> = monthlyRows.map((row) => [
      row.monthName,
      row.upCount,
      row.downCount,
      row.totalChecks,
      row.uptimePercent !== null ? row.uptimePercent.toFixed(2) : '0.00',
    ]);

    csvRows.push([
      `Total Tahunan (${selectedYear})`,
      annualSummary.totalUp,
      annualSummary.totalDown,
      annualSummary.totalChecks,
      annualSummary.uptimePercent !== null
        ? annualSummary.uptimePercent.toFixed(2)
        : '0.00',
    ]);

    const slug = selectedWebsite.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const filename = `laporan-tahunan-${slug || 'website'}-${selectedYear}.csv`;

    downloadCsv(filename, headers, csvRows);
    showToast(`Laporan tahunan berhasil diunduh (${filename}).`, 'success');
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

  if (metaReady && websites.length === 0) {
    return (
      <div className="rounded-2xl bg-white p-12 shadow-xs ring-1 ring-slate-200/80 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
          <Globe className="h-6 w-6" />
        </div>
        <h3 className="text-sm font-semibold text-slate-900">
          Belum ada website terdaftar
        </h3>
        <p className="mt-1 max-w-sm mx-auto text-xs text-slate-500">
          Tambahkan website terlebih dahulu di menu Master Website untuk melihat laporan tahunan per website.
        </p>
        <Link
          to="/websites"
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors"
        >
          Ke Master Website
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Filter Card */}
      <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <CalendarRange className="h-4 w-4 text-indigo-500" />
            <span>Pilih pemilik terlebih dahulu, lalu pilih website dan tahun (Januari s/d Desember)</span>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!selectedWebsite || loadingReport}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              1. Pilih Pemilik (Owner)
            </label>
            <select
              value={selectedOwnerId}
              onChange={(e) => handleOwnerChange(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            >
              <option value="">-- Pilih Pemilik --</option>
              {owners.map((owner) => {
                const count = websiteCountByOwner[owner.id] || 0;
                return (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                    {owner.organization ? ` (${owner.organization})` : ''} — {count} web
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              2. Pilih Website
            </label>
            <select
              value={selectedWebsiteId}
              onChange={(e) => handleWebsiteChange(e.target.value)}
              disabled={!selectedOwnerId || filteredWebsites.length === 0}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {!selectedOwnerId ? (
                <option value="">-- Pilih Pemilik Dahulu --</option>
              ) : filteredWebsites.length === 0 ? (
                <option value="">Belum ada website</option>
              ) : (
                filteredWebsites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              3. Pilih Tahun
            </label>
            <select
              value={selectedYear}
              onChange={(e) => handleYearChange(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            >
              {yearOptions.map((year) => (
                <option key={year} value={year}>
                  Tahun {year}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void fetchAnnualReport()}
              disabled={loadingReport || !selectedWebsiteId}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingReport ? 'animate-spin' : ''}`}
              />
              Muat Ulang
            </button>
          </div>
        </div>
      </div>

      {!selectedOwnerId ? (
        <div className="rounded-2xl bg-white p-12 shadow-xs ring-1 ring-slate-200/80 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 mb-3">
            <Users className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            Pilih Pemilik (Owner) Terlebih Dahulu
          </h3>
          <p className="mt-1 max-w-sm mx-auto text-xs text-slate-500">
            Silakan pilih pemilik website pada filter di atas untuk menampilkan daftar websitenya dan melihat laporan tahunan.
          </p>
        </div>
      ) : !selectedWebsite ? (
        <div className="rounded-2xl bg-white p-12 shadow-xs ring-1 ring-slate-200/80 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
            <Globe className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            Pemilik ini belum memiliki website
          </h3>
          <p className="mt-1 max-w-sm mx-auto text-xs text-slate-500">
            Pilih pemilik lain atau tambahkan website untuk{' '}
            <strong className="font-medium text-slate-700">
              {selectedOwner?.name ?? 'pemilik ini'}
            </strong>{' '}
            di menu Master Website.
          </p>
        </div>
      ) : (
        <>
          {/* Selected Website Header */}
          <div className="rounded-2xl bg-white px-5 py-4 shadow-xs ring-1 ring-slate-200/80 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                {selectedWebsite.name}
              </h2>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  selectedWebsite.active
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                    : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
                }`}
              >
                {selectedWebsite.active ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <a
                href={selectedWebsite.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-indigo-600 hover:underline"
              >
                <span>{selectedWebsite.url}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
              <span>·</span>
              <span>
                Pemilik:{' '}
                <strong className="font-medium text-slate-700">
                  {selectedOwner?.name ?? 'Tidak terdaftar'}
                </strong>
                {selectedOwner?.organization ? ` (${selectedOwner.organization})` : ''}
              </span>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200/70">
            <CalendarRange className="h-3.5 w-3.5" />
            Tahun {selectedYear}
          </span>
        </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Up</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <ArrowUpCircle className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight text-emerald-700 tabular-nums">
            {annualSummary.totalUp.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-xs text-slate-500">Pengecekan berhasil</p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Down</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <ArrowDownCircle className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight text-rose-700 tabular-nums">
            {annualSummary.totalDown.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-xs text-slate-500">Pengecekan gagal / down</p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Pengecekan</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {annualSummary.totalChecks.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-xs text-slate-500">Januari s/d Desember {selectedYear}</p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Persentase Tahunan</p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <p
            className={`mt-3 text-2xl font-bold tracking-tight tabular-nums ${
              annualSummary.uptimePercent !== null
                ? getUptimeTextColor(annualSummary.uptimePercent)
                : 'text-slate-900'
            }`}
          >
            {annualSummary.uptimePercent !== null
              ? `${annualSummary.uptimePercent.toFixed(2)}%`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">Rata-rata uptime tahun {selectedYear}</p>
        </div>
      </div>

      {/* Monthly Table (Januari - Desember) */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-slate-200/80 overflow-hidden">
        {loadingReport ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="text-xs text-slate-500">
              Memuat laporan tahunan {selectedYear}...
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 pl-6 pr-3">Bulan</th>
                  <th className="px-3 py-3.5 text-right">Up</th>
                  <th className="px-3 py-3.5 text-right">Down</th>
                  <th className="px-3 py-3.5 text-right">Total</th>
                  <th className="py-3.5 pl-3 pr-6">Persentase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {monthlyRows.map((row) => (
                  <tr
                    key={row.monthIndex}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3.5 pl-6 pr-3 font-medium text-slate-900">
                      {row.monthName}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold tabular-nums">
                      <span
                        className={
                          row.upCount > 0 ? 'text-emerald-600' : 'text-slate-400'
                        }
                      >
                        {row.upCount.toLocaleString('id-ID')}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold tabular-nums">
                      <span
                        className={
                          row.downCount > 0 ? 'text-rose-600' : 'text-slate-400'
                        }
                      >
                        {row.downCount.toLocaleString('id-ID')}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-xs font-medium text-slate-700 tabular-nums">
                      {row.totalChecks.toLocaleString('id-ID')}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 min-w-[200px]">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span
                          className={`font-mono font-semibold tabular-nums ${getUptimeTextColor(
                            row.uptimePercent
                          )}`}
                        >
                          {row.uptimePercent !== null
                            ? `${row.uptimePercent.toFixed(2)}%`
                            : '—'}
                        </span>
                        {row.totalChecks === 0 && (
                          <span className="text-[11px] text-slate-400">
                            Belum ada data
                          </span>
                        )}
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
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50/90 text-sm font-semibold">
                  <td className="py-4 pl-6 pr-3 text-slate-900">
                    Total Tahunan ({selectedYear})
                  </td>
                  <td className="px-3 py-4 text-right font-mono text-xs font-bold text-emerald-700 tabular-nums">
                    {annualSummary.totalUp.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-4 text-right font-mono text-xs font-bold text-rose-700 tabular-nums">
                    {annualSummary.totalDown.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-4 text-right font-mono text-xs font-bold text-slate-900 tabular-nums">
                    {annualSummary.totalChecks.toLocaleString('id-ID')}
                  </td>
                  <td className="py-4 pl-3 pr-6">
                    <span
                      className={`font-mono text-xs font-bold tabular-nums ${getUptimeTextColor(
                        annualSummary.uptimePercent
                      )}`}
                    >
                      {annualSummary.uptimePercent !== null
                        ? `${annualSummary.uptimePercent.toFixed(2)}%`
                        : '—'}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
