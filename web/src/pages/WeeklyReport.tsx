import { useCallback, useEffect, useMemo, useState } from 'react';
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
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { db } from '../firebase';
import { useToast } from '../context/ToastContext';
import { getDateAndHourWIB, getTodayWIB } from '../utils/format';
import type { Website, WebsiteLogsByDate } from '../types';

interface HourStatus {
  totalChecks: number;
  upChecks: number;
  downChecks: number;
}

interface WeeklyWebsiteReport {
  website: Website;
  hours: HourStatus[];
  totalChecks: number;
  upChecks: number;
  downChecks: number;
}

interface WeekDay {
  dateKey: string;
  label: string;
  hours: HourStatus[];
}

const EMPTY_HOUR_STATUS = (): HourStatus => ({
  totalChecks: 0,
  upChecks: 0,
  downChecks: 0,
});

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function getMondayDateKey(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  return date.toISOString().slice(0, 10);
}

function formatWeekDay(dateKey: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'UTC',
    weekday: 'long',
    day: '2-digit',
    month: 'short',
  }).format(new Date(`${dateKey}T00:00:00Z`));
}

function getHourColor(status: HourStatus): string {
  if (status.totalChecks === 0) return 'bg-slate-200';
  if (status.upChecks === status.totalChecks) return 'bg-emerald-500';
  if (status.downChecks === status.totalChecks) return 'bg-rose-500';
  return 'bg-orange-400';
}

export function WeeklyReport() {
  const { showToast } = useToast();
  const [websites, setWebsites] = useState<Website[]>([]);
  const [metaReady, setMetaReady] = useState(false);
  const [selectedDate, setSelectedDate] = useState(getTodayWIB);
  const [reports, setReports] = useState<WeeklyWebsiteReport[]>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  const weekStartDate = useMemo(
    () => getMondayDateKey(selectedDate),
    [selectedDate]
  );
  const weekDateKeys = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(weekStartDate, index)),
    [weekStartDate]
  );
  const currentWeekStart = useMemo(
    () => getMondayDateKey(getTodayWIB()),
    []
  );

  const weekDays = useMemo<WeekDay[]>(
    () =>
      weekDateKeys.map((dateKey) => ({
        dateKey,
        label: formatWeekDay(dateKey),
        hours: Array.from({ length: 24 }, EMPTY_HOUR_STATUS),
      })),
    [weekDateKeys]
  );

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

  const fetchReport = useCallback(async () => {
    if (!db || !metaReady) return;
    if (websites.length === 0) {
      setReports([]);
      return;
    }

    setLoadingReport(true);
    try {
      const weekEndDate = weekDateKeys[6];
      const result = await Promise.all(
        websites.map(async (website): Promise<WeeklyWebsiteReport> => {
          const logsQuery = query(
            ref(db!, `logs/${website.id}`),
            orderByKey(),
            startAt(weekStartDate),
            endAt(weekEndDate)
          );
          const snap = await get(logsQuery);
          const logsByDate = (snap.val() || {}) as WebsiteLogsByDate;
          const hours = Array.from({ length: 168 }, EMPTY_HOUR_STATUS);
          let totalChecks = 0;
          let upChecks = 0;
          let downChecks = 0;

          for (const dailyLogs of Object.values(logsByDate)) {
            if (!dailyLogs || typeof dailyLogs !== 'object') continue;
            for (const [timestampKey, entry] of Object.entries(dailyLogs)) {
              if (!entry || typeof entry !== 'object') continue;
              const timestamp = Number(timestampKey);
              if (!Number.isFinite(timestamp)) continue;

              const { dateKey, hour } = getDateAndHourWIB(timestamp);
              const dayIndex = weekDateKeys.indexOf(dateKey);
              if (dayIndex < 0 || hour < 0 || hour > 23) continue;

              const hourStatus = hours[dayIndex * 24 + hour];
              if (!hourStatus) continue;
              hourStatus.totalChecks += 1;
              totalChecks += 1;
              if (entry.isUp) {
                hourStatus.upChecks += 1;
                upChecks += 1;
              } else {
                hourStatus.downChecks += 1;
                downChecks += 1;
              }
            }
          }

          return {
            website,
            hours,
            totalChecks,
            upChecks,
            downChecks,
          };
        })
      );
      setReports(result);
    } catch {
      showToast('Gagal memuat data laporan mingguan dari database.', 'error');
    } finally {
      setLoadingReport(false);
    }
  }, [metaReady, showToast, weekDateKeys, weekStartDate, websites]);

  useEffect(() => {
    if (metaReady) void fetchReport();
  }, [fetchReport, metaReady]);

  const shiftWeek = (offset: number) => {
    setSelectedDate(addDays(weekStartDate, offset * 7));
  };

  const legendItems = [
    { color: 'bg-emerald-500', label: 'UP sepanjang jam' },
    { color: 'bg-rose-500', label: 'DOWN sepanjang jam' },
    { color: 'bg-orange-400', label: 'Campuran UP/DOWN' },
    { color: 'bg-slate-200', label: 'Tidak ada data' },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <CalendarDays className="h-4 w-4 text-indigo-500" />
            <span>
              Minggu {weekDays[0]?.label} – {weekDays[6]?.label} WIB · 1 bar = 1 jam
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => shiftWeek(-1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              aria-label="Minggu sebelumnya"
            >
              <ChevronLeft className="h-4 w-4" />
              Sebelumnya
            </button>
            <input
              type="date"
              aria-label="Pilih tanggal dalam minggu"
              value={selectedDate}
              max={getTodayWIB()}
              onChange={(event) => {
                if (event.target.value) setSelectedDate(event.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            />
            <button
              type="button"
              onClick={() => shiftWeek(1)}
              disabled={weekStartDate >= currentWeekStart}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Minggu berikutnya"
            >
              Berikutnya
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void fetchReport()}
              disabled={loadingReport}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingReport ? 'animate-spin' : ''}`}
              />
              Muat ulang
            </button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-4">
          {legendItems.map((item) => (
            <div key={item.label} className="flex items-center gap-2 text-[11px] text-slate-600">
              <span className={`h-3 w-3 rounded-sm ${item.color}`} />
              {item.label}
            </div>
          ))}
        </div>
      </div>

      {!metaReady || loadingReport ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-white py-16 shadow-xs ring-1 ring-slate-200/80">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <p className="text-xs text-slate-500">Memuat laporan mingguan...</p>
        </div>
      ) : websites.length === 0 ? (
        <div className="rounded-2xl bg-white px-4 py-16 text-center text-xs text-slate-500 shadow-xs ring-1 ring-slate-200/80">
          Belum ada website terdaftar untuk ditampilkan.
        </div>
      ) : (
        <div className="space-y-4">
          {reports.map((report) => {
            const uptimePercent =
              report.totalChecks > 0
                ? ((report.upChecks / report.totalChecks) * 100).toFixed(2)
                : null;

            return (
              <section
                key={report.website.id}
                className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-slate-900">
                      {report.website.name}
                    </h2>
                    <a
                      href={report.website.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 block max-w-full truncate font-mono text-[11px] text-indigo-600 hover:underline"
                    >
                      {report.website.url}
                    </a>
                  </div>
                  <p className="text-right text-xs font-medium text-slate-600 tabular-nums">
                    {uptimePercent === null ? 'Belum ada data' : `${uptimePercent}% uptime`}
                    <span className="mt-1 block text-[10px] font-normal text-slate-400">
                      {report.totalChecks.toLocaleString('id-ID')} pengecekan
                    </span>
                  </p>
                </div>

                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 p-3">
                  <div className="grid min-w-[1050px] grid-cols-7 gap-2">
                    {weekDays.map((day, dayIndex) => (
                      <div key={day.dateKey} className="min-w-0">
                        <div className="mb-2 flex items-center justify-between gap-1 text-[10px] font-medium text-slate-500">
                          <span className="truncate capitalize">{day.label.split(' ')[0]}</span>
                          <span className="tabular-nums">
                            {day.dateKey.slice(8, 10)}
                          </span>
                        </div>
                        <div
                          className="grid grid-cols-[repeat(24,minmax(3px,1fr))] gap-[2px]"
                          aria-label={`${day.label}: 24 pengecekan per jam`}
                        >
                          {Array.from({ length: 24 }, (_, hour) => {
                            const status = report.hours[dayIndex * 24 + hour];
                            if (!status) return null;
                            const nextHour = String((hour + 1) % 24).padStart(2, '0');
                            const checkLabel =
                              status.totalChecks === 0
                                ? 'Tidak ada data pengecekan'
                                : `${status.totalChecks} cek: ${status.upChecks} UP, ${status.downChecks} DOWN`;

                            return (
                              <span
                                key={hour}
                                title={`${day.label}, ${String(hour).padStart(2, '0')}:00–${nextHour}:00 WIB · ${checkLabel}`}
                                aria-label={`${String(hour).padStart(2, '0')}:00 WIB, ${checkLabel}`}
                                className={`h-6 min-w-[3px] rounded-sm ${getHourColor(status)}`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex justify-between border-t border-slate-100 pt-2 text-[10px] text-slate-400">
                    <span>Senin 00.00 WIB</span>
                    <span>Minggu 23.00 WIB</span>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
      <p className="text-[11px] text-slate-500">
        Status per jam dihitung dari seluruh pengecekan dalam jam tersebut. Minggu dimulai Senin pukul 00.00 WIB.
      </p>
    </div>
  );
}
