import { useCallback, useEffect, useMemo, useState } from 'react';
import { endAt, get, onValue, orderByKey, query, ref, startAt } from 'firebase/database';
import { CalendarRange, Download, RefreshCw } from 'lucide-react';
import { db } from '../firebase';
import { useToast } from '../context/ToastContext';
import {
  downloadCsv,
  formatResponseTime,
  getCurrentYearWIB,
  getDateAndHourWIB,
  getTodayWIB,
} from '../utils/format';
import type { Website, WebsiteLogsByDate } from '../types';

interface PeriodMetric {
  totalChecks: number;
  upChecks: number;
  downChecks: number;
  responseSamples: number;
  responseTimeSum: number;
}

interface MonthlyWebsiteRow {
  websiteId: string;
  websiteName: string;
  url: string;
  periods: PeriodMetric[];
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

const HOURS_PER_PERIOD = 4;
const PERIODS_PER_DAY = 24 / HOURS_PER_PERIOD;

function createEmptyPeriod(): PeriodMetric {
  return {
    totalChecks: 0,
    upChecks: 0,
    downChecks: 0,
    responseSamples: 0,
    responseTimeSum: 0,
  };
}

function getPeriodColor(period: PeriodMetric): string {
  if (period.totalChecks === 0) return 'bg-slate-200';
  if (period.upChecks === period.totalChecks) return 'bg-emerald-500';
  if (period.downChecks === period.totalChecks) return 'bg-rose-500';
  return 'bg-orange-400';
}

function getUptimePercent(period: PeriodMetric): number | null {
  if (period.totalChecks === 0) return null;
  return Number(((period.upChecks / period.totalChecks) * 100).toFixed(2));
}

function getAverageResponseTime(period: PeriodMetric): number | null {
  if (period.responseSamples === 0) return null;
  return Math.round(period.responseTimeSum / period.responseSamples);
}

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
          const periods = Array.from(
            { length: dayCount * PERIODS_PER_DAY },
            createEmptyPeriod
          );
          let totalChecks = 0;
          let upChecks = 0;
          let responseSamples = 0;
          let responseTimeSum = 0;

          for (const dailyLogs of Object.values(logsByDate)) {
            if (!dailyLogs || typeof dailyLogs !== 'object') continue;
            for (const [timestampKey, entry] of Object.entries(dailyLogs)) {
              if (!entry || typeof entry !== 'object') continue;
              const timestamp = Number(timestampKey);
              if (!Number.isFinite(timestamp)) continue;

              const { dateKey, hour } = getDateAndHourWIB(timestamp);
              const day = Number(dateKey.slice(-2));
              if (day < 1 || day > dayCount || hour < 0 || hour > 23) continue;

              const periodIndex =
                (day - 1) * PERIODS_PER_DAY + Math.floor(hour / HOURS_PER_PERIOD);
              const period = periods[periodIndex];
              if (!period) continue;

              period.totalChecks += 1;
              totalChecks += 1;
              if (entry.isUp) {
                period.upChecks += 1;
                upChecks += 1;
              } else {
                period.downChecks += 1;
              }
              if (typeof entry.responseTimeMs === 'number' && entry.responseTimeMs >= 0) {
                period.responseSamples += 1;
                period.responseTimeSum += entry.responseTimeMs;
                responseSamples += 1;
                responseTimeSum += entry.responseTimeMs;
              }
            }
          }

          return {
            websiteId: site.id,
            websiteName: site.name,
            url: site.url,
            periods,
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
      for (let periodIndex = 0; periodIndex < PERIODS_PER_DAY; periodIndex += 1) {
        const startHour = periodIndex * HOURS_PER_PERIOD;
        const endHour = startHour + HOURS_PER_PERIOD;
        const prefix = `${day} ${String(startHour).padStart(2, '0')}-${String(endHour).padStart(2, '0')}`;
        headers.push(`${prefix} Uptime (%)`, `${prefix} Avg Response Time (ms)`);
      }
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
      for (const period of row.periods) {
        values.push(
          getUptimePercent(period)?.toFixed(2) ?? '',
          getAverageResponseTime(period) ?? ''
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
            <span>Enam bar per tanggal; setiap bar mewakili 4 jam</span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void fetchReport()}
              disabled={loadingReport}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingReport ? 'animate-spin' : ''}`}
              />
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

        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-4">
          {[
            { color: 'bg-emerald-500', label: 'UP sepanjang 4 jam' },
            { color: 'bg-rose-500', label: 'DOWN sepanjang 4 jam' },
            { color: 'bg-orange-400', label: 'Campuran UP/DOWN' },
            { color: 'bg-slate-200', label: 'Tidak ada data' },
          ].map((item) => (
            <div
              key={item.label}
              className="flex items-center gap-2 text-[11px] text-slate-600"
            >
              <span className={`h-3 w-3 rounded-sm ${item.color}`} />
              {item.label}
            </div>
          ))}
          <span className="text-[11px] text-slate-500">
            Urutan bar per tanggal: 00–04, 04–08, 08–12, 12–16, 16–20, 20–24 WIB
          </span>
        </div>
      </div>

      {!metaReady || loadingReport ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-white py-16 shadow-xs ring-1 ring-slate-200/80">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <p className="text-xs text-slate-500">Menghitung metrik bulanan...</p>
        </div>
      ) : websites.length === 0 ? (
        <div className="rounded-2xl bg-white px-4 py-16 text-center text-xs text-slate-500 shadow-xs ring-1 ring-slate-200/80">
          Belum ada website terdaftar untuk ditampilkan.
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((row) => {
            const monthlyUptime =
              row.totalChecks > 0
                ? ((row.upChecks / row.totalChecks) * 100).toFixed(2)
                : null;
            const monthlyResponse =
              row.responseSamples > 0
                ? Math.round(row.responseTimeSum / row.responseSamples)
                : null;
            const chartMinWidth = Math.max(900, dayCount * 52);

            return (
              <section
                key={row.websiteId}
                className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-slate-900">
                      {row.websiteName}
                    </h2>
                    <a
                      href={row.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 block max-w-full truncate font-mono text-[11px] text-indigo-600 hover:underline"
                    >
                      {row.url}
                    </a>
                  </div>
                  <p className="text-right text-xs font-medium text-slate-600 tabular-nums">
                    {monthlyUptime === null
                      ? 'Belum ada data'
                      : `${monthlyUptime}% uptime`}
                    <span className="mt-1 block text-[10px] font-normal text-slate-400">
                      Rata-rata response time: {formatResponseTime(monthlyResponse)}
                    </span>
                  </p>
                </div>

                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 p-3">
                  <div style={{ minWidth: `${chartMinWidth}px` }}>
                    <div
                      className="grid gap-1"
                      style={{
                        gridTemplateColumns: `repeat(${dayCount}, minmax(0, 1fr))`,
                      }}
                    >
                      {Array.from({ length: dayCount }, (_, dayIndex) => {
                        const day = dayIndex + 1;
                        const dateKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                        return (
                          <div key={dateKey} className="min-w-0">
                            <p className="mb-2 text-center text-[10px] font-medium tabular-nums text-slate-500">
                              {String(day).padStart(2, '0')}
                            </p>
                            <div className="grid grid-cols-6 gap-[2px]">
                              {Array.from(
                                { length: PERIODS_PER_DAY },
                                (_, periodIndex) => {
                                  const period = row.periods[
                                    dayIndex * PERIODS_PER_DAY + periodIndex
                                  ];
                                  if (!period) return null;

                                  const startHour = periodIndex * HOURS_PER_PERIOD;
                                  const endHour = startHour + HOURS_PER_PERIOD;
                                  const uptime = getUptimePercent(period);
                                  const responseTime = getAverageResponseTime(period);
                                  const details =
                                    period.totalChecks > 0
                                      ? `Uptime: ${uptime?.toFixed(2)}% · Rata-rata response time: ${formatResponseTime(responseTime)} · ${period.totalChecks} pengecekan (${period.upChecks} UP, ${period.downChecks} DOWN)`
                                      : 'Belum ada data pengecekan';
                                  const tooltip = `${day} ${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}, ${String(startHour).padStart(2, '0')}.00–${String(endHour).padStart(2, '0')}.00 WIB · ${details}`;

                                  return (
                                    <button
                                      key={periodIndex}
                                      type="button"
                                      title={tooltip}
                                      aria-label={tooltip}
                                      className={`h-8 min-w-0 cursor-help rounded-sm ${getPeriodColor(period)}`}
                                    />
                                  );
                                }
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
      <p className="text-[11px] text-slate-500">
        Arahkan kursor ke bar untuk melihat uptime dan rata-rata response time pada interval 4 jam tersebut.
      </p>
    </div>
  );
}
