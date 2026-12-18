import { useCallback, useEffect, useMemo, useState } from 'react';
import { endAt, get, onValue, orderByKey, query, ref, startAt } from 'firebase/database';
import { CalendarRange, Download, RefreshCw } from 'lucide-react';
import { db } from '../firebase';
import { useToast } from '../context/ToastContext';
import { downloadCsv, formatResponseTime, getCurrentYearWIB, getTodayWIB } from '../utils/format';
import type { Website, WebsiteLogsByDate } from '../types';

interface DailyMetric {
  totalChecks: number;
  upChecks: number;
  responseTimeMs: number | null;
  uptimePercent: number | null;
}

interface MonthlyWebsiteRow {
  websiteId: string;
  websiteName: string;
  url: string;
  days: Record<number, DailyMetric>;
  totalChecks: number;
  upChecks: number;
  responseSamples: number;
  responseTimeSum: number;
}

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

export function MonthlyReport() {
  const { showToast } = useToast();
  const currentYear = useMemo(() => getCurrentYearWIB(), []);
  const [websites, setWebsites] = useState<Website[]>([]);
  const [metaReady, setMetaReady] = useState(false);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedMonth, setSelectedMonth] = useState(() => Number(getTodayWIB().slice(5, 7)));
  const [rows, setRows] = useState<MonthlyWebsiteRow[]>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  useEffect(() => {
    if (!db) {
      setMetaReady(true);
      return;
    }

    const unsubscribe = onValue(ref(db, 'websites'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Website, 'id'>>;
      setWebsites(
        Object.entries(data)
          .map(([id, item]) => ({ id, ...item }))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      setMetaReady(true);
    });

    return unsubscribe;
  }, []);

  const yearOptions = useMemo(() => {
    const createdYears = websites
      .map((site) => new Date(site.createdAt).getFullYear())
      .filter((year) => year >= 2000 && year <= currentYear);
    const firstYear = Math.min(currentYear - 4, ...createdYears);
    return Array.from(
      { length: currentYear - firstYear + 1 },
      (_, index) => currentYear - index
    );
  }, [currentYear, websites]);

  const dayCount = new Date(selectedYear, selectedMonth, 0).getDate();

  const fetchReport = useCallback(async () => {
    if (!db || !metaReady) return;
    if (websites.length === 0) {
      setRows([]);
      return;
    }

    setLoadingReport(true);
    try {
      const monthKey = String(selectedMonth).padStart(2, '0');
      const startKey = `${selectedYear}-${monthKey}-01`;
      const endKey = `${selectedYear}-${monthKey}-${String(dayCount).padStart(2, '0')}`;
      const results = await Promise.all(
        websites.map(async (site): Promise<MonthlyWebsiteRow> => {
          const logsQuery = query(
            ref(db!, `logs/${site.id}`),
            orderByKey(),
            startAt(startKey),
            endAt(endKey)
          );
          const snap = await get(logsQuery);
          const logsByDate = (snap.val() || {}) as WebsiteLogsByDate;
          const days: Record<number, DailyMetric> = {};
          let totalChecks = 0;
          let upChecks = 0;
          let responseSamples = 0;
          let responseTimeSum = 0;

          for (const [dateKey, dailyLogs] of Object.entries(logsByDate)) {
            if (!dailyLogs || typeof dailyLogs !== 'object') continue;
            const day = Number(dateKey.slice(-2));
            if (!Number.isInteger(day) || day < 1 || day > dayCount) continue;

            let dayChecks = 0;
            let dayUpChecks = 0;
            let dayResponseSamples = 0;
            let dayResponseTimeSum = 0;
            for (const entry of Object.values(dailyLogs)) {
              if (!entry || typeof entry !== 'object') continue;
              dayChecks += 1;
              if (entry.isUp) dayUpChecks += 1;
              if (typeof entry.responseTimeMs === 'number' && entry.responseTimeMs >= 0) {
                dayResponseSamples += 1;
                dayResponseTimeSum += entry.responseTimeMs;
              }
            }

            if (dayChecks === 0) continue;
            totalChecks += dayChecks;
            upChecks += dayUpChecks;
            responseSamples += dayResponseSamples;
            responseTimeSum += dayResponseTimeSum;
            days[day] = {
              totalChecks: dayChecks,
              upChecks: dayUpChecks,
              responseTimeMs:
                dayResponseSamples > 0
                  ? Math.round(dayResponseTimeSum / dayResponseSamples)
                  : null,
              uptimePercent: Number(((dayUpChecks / dayChecks) * 100).toFixed(2)),
            };
          }

          return {
            websiteId: site.id,
            websiteName: site.name,
            url: site.url,
            days,
            totalChecks,
            upChecks,
            responseSamples,
            responseTimeSum,
          };
        })
      );
      setRows(results);
    } catch {
      showToast('Gagal memuat data laporan bulanan dari database.', 'error');
    } finally {
      setLoadingReport(false);
    }
  }, [dayCount, metaReady, selectedMonth, selectedYear, showToast, websites]);

  useEffect(() => {
    if (metaReady) void fetchReport();
  }, [fetchReport, metaReady]);

  const handleExportCsv = () => {
    if (rows.length === 0) {
      showToast('Tidak ada data laporan untuk diekspor.', 'info');
      return;
    }

    const headers = [
      'Nama Website',
      'URL',
      'Uptime Bulanan (%)',
      'Rata-rata Response Time Bulanan (ms)',
    ];
    for (let day = 1; day <= dayCount; day += 1) {
      headers.push(`${day} Uptime (%)`, `${day} Rata-rata Response Time (ms)`);
    }
    const csvRows = rows.map((row) => {
      const monthlyUptime =
        row.totalChecks > 0
          ? Number(((row.upChecks / row.totalChecks) * 100).toFixed(2))
          : '';
      const monthlyResponse =
        row.responseSamples > 0
          ? Math.round(row.responseTimeSum / row.responseSamples)
          : '';
      const values: Array<string | number> = [
        row.websiteName,
        row.url,
        monthlyUptime,
        monthlyResponse,
      ];
      for (let day = 1; day <= dayCount; day += 1) {
        const metric = row.days[day];
        values.push(
          metric?.uptimePercent !== null && metric?.uptimePercent !== undefined
            ? metric.uptimePercent.toFixed(2)
            : '',
          metric?.responseTimeMs ?? ''
        );
      }
      return values;
    });

    const monthKey = String(selectedMonth).padStart(2, '0');
    const filename = `laporan-bulanan-${selectedYear}-${monthKey}.csv`;
    downloadCsv(filename, headers, csvRows);
    showToast(`Laporan bulanan berhasil diunduh (${filename}).`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <CalendarRange className="h-4 w-4 text-indigo-500" />
            <span>Uptime dan rata-rata response time harian per website</span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void fetchReport()}
              disabled={loadingReport}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingReport ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={rows.length === 0 || loadingReport}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="monthly-report-month"
              className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-500"
            >
              Bulan
            </label>
            <select
              id="monthly-report-month"
              value={selectedMonth}
              onChange={(event) => setSelectedMonth(Number(event.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            >
              {MONTH_NAMES.map((month, index) => (
                <option key={month} value={index + 1}>
                  {month}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="monthly-report-year"
              className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-500"
            >
              Tahun
            </label>
            <select
              id="monthly-report-year"
              value={selectedYear}
              onChange={(event) => setSelectedYear(Number(event.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            >
              {yearOptions.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-slate-200/80 overflow-hidden">
        {loadingReport || !metaReady ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="text-xs text-slate-500">Menghitung metrik bulanan...</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500">
            Belum ada website terdaftar untuk ditampilkan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="sticky left-0 z-10 min-w-52 bg-slate-50 px-4 py-3.5">
                    Website
                  </th>
                  {Array.from({ length: dayCount }, (_, index) => (
                    <th key={index + 1} className="min-w-28 px-2 py-3.5 text-center">
                      Tgl {index + 1}
                    </th>
                  ))}
                  <th className="min-w-32 px-3 py-3.5 text-center">Rata-rata Bulanan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rows.map((row) => {
                  const monthlyUptime =
                    row.totalChecks > 0
                      ? Number(((row.upChecks / row.totalChecks) * 100).toFixed(2))
                      : null;
                  const monthlyResponse =
                    row.responseSamples > 0
                      ? Math.round(row.responseTimeSum / row.responseSamples)
                      : null;

                  return (
                    <tr key={row.websiteId} className="hover:bg-slate-50/80">
                      <td className="sticky left-0 z-10 min-w-52 bg-white px-4 py-3">
                        <p className="font-semibold text-slate-900">{row.websiteName}</p>
                        <a
                          href={row.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 block max-w-52 truncate font-mono text-[10px] text-indigo-600 hover:underline"
                        >
                          {row.url}
                        </a>
                      </td>
                      {Array.from({ length: dayCount }, (_, index) => {
                        const metric = row.days[index + 1];
                        return (
                          <td key={index + 1} className="px-2 py-3 text-center tabular-nums">
                            {metric ? (
                              <>
                                <p className="font-semibold text-slate-800">
                                  {metric.uptimePercent?.toFixed(2)}%
                                </p>
                                <p className="mt-1 text-[10px] text-slate-500">
                                  {formatResponseTime(metric.responseTimeMs)}
                                </p>
                              </>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-3 text-center tabular-nums">
                        {monthlyUptime !== null ? (
                          <>
                            <p className="font-semibold text-slate-800">
                              {monthlyUptime.toFixed(2)}%
                            </p>
                            <p className="mt-1 text-[10px] text-slate-500">
                              {formatResponseTime(monthlyResponse)}
                            </p>
                          </>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        Tiap tanggal menampilkan uptime (%) dan rata-rata response time. Tanda — berarti belum ada pengecekan.
      </p>
    </div>
  );
}
