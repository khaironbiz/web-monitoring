import { useCallback, useEffect, useMemo, useState } from 'react';
import { get, onValue, ref } from 'firebase/database';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { db } from '../firebase';
import { useToast } from '../context/ToastContext';
import {
  formatResponseTime,
  getDateHourMinuteWIB,
  getTodayWIB,
} from '../utils/format';
import type { LogEntry, Website } from '../types';

interface SlotStatus {
  totalChecks: number;
  upChecks: number;
  downChecks: number;
  responseSum: number;
  responseSamples: number;
  lastError: string | null;
}

interface DailyWebsiteReport {
  website: Website;
  slots: SlotStatus[];
  totalChecks: number;
  upChecks: number;
  downChecks: number;
}

const SLOTS_PER_HOUR = 6;
const HOURS_PER_DAY = 24;
const TOTAL_SLOTS = SLOTS_PER_HOUR * HOURS_PER_DAY;

const EMPTY_SLOT_STATUS = (): SlotStatus => ({
  totalChecks: 0,
  upChecks: 0,
  downChecks: 0,
  responseSum: 0,
  responseSamples: 0,
  lastError: null,
});

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function formatFullDate(dateKey: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'UTC',
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${dateKey}T00:00:00Z`));
}

function getSlotColor(status: SlotStatus): string {
  if (status.totalChecks === 0) return 'bg-slate-200';
  if (status.upChecks === status.totalChecks) return 'bg-emerald-500';
  if (status.downChecks === status.totalChecks) return 'bg-rose-500';
  return 'bg-orange-400';
}

function formatSlotRange(hour: number, slotInHour: number): string {
  const startMin = slotInHour * 10;
  const endMinTotal = startMin + 10;
  const endHour = endMinTotal === 60 ? (hour + 1) % 24 : hour;
  const endMin = endMinTotal % 60;
  const h1 = String(hour).padStart(2, '0');
  const m1 = String(startMin).padStart(2, '0');
  const h2 = String(endHour).padStart(2, '0');
  const m2 = String(endMin).padStart(2, '0');
  return `${h1}:${m1}–${h2}:${m2} WIB`;
}

export function DailyReport() {
  const { showToast } = useToast();
  const [websites, setWebsites] = useState<Website[]>([]);
  const [metaReady, setMetaReady] = useState(false);
  const [selectedDate, setSelectedDate] = useState(getTodayWIB);
  const [reports, setReports] = useState<DailyWebsiteReport[]>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  const todayWIB = useMemo(() => getTodayWIB(), []);
  const formattedSelectedDate = useMemo(
    () => formatFullDate(selectedDate),
    [selectedDate]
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
      const result = await Promise.all(
        websites.map(async (website): Promise<DailyWebsiteReport> => {
          const snap = await get(ref(db!, `logs/${website.id}/${selectedDate}`));
          const dailyLogs = (snap.val() || {}) as Record<string, LogEntry>;
          const slots = Array.from({ length: TOTAL_SLOTS }, EMPTY_SLOT_STATUS);
          let totalChecks = 0;
          let upChecks = 0;
          let downChecks = 0;

          for (const [timestampKey, entry] of Object.entries(dailyLogs)) {
            if (!entry || typeof entry !== 'object') continue;
            const timestamp = Number(timestampKey);
            if (!Number.isFinite(timestamp)) continue;

            const { dateKey, hour, minute } = getDateHourMinuteWIB(timestamp);
            if (dateKey !== selectedDate || hour < 0 || hour > 23) continue;

            const slotInHour = Math.min(5, Math.max(0, Math.floor(minute / 10)));
            const slotStatus = slots[hour * SLOTS_PER_HOUR + slotInHour];
            if (!slotStatus) continue;

            slotStatus.totalChecks += 1;
            totalChecks += 1;
            if (entry.isUp) {
              slotStatus.upChecks += 1;
              upChecks += 1;
            } else {
              slotStatus.downChecks += 1;
              downChecks += 1;
              if (entry.error) slotStatus.lastError = entry.error;
            }
            if (typeof entry.responseTimeMs === 'number') {
              slotStatus.responseSum += entry.responseTimeMs;
              slotStatus.responseSamples += 1;
            }
          }

          return {
            website,
            slots,
            totalChecks,
            upChecks,
            downChecks,
          };
        })
      );
      setReports(result);
    } catch {
      showToast('Gagal memuat data laporan harian dari database.', 'error');
    } finally {
      setLoadingReport(false);
    }
  }, [metaReady, selectedDate, showToast, websites]);

  useEffect(() => {
    if (metaReady) void fetchReport();
  }, [fetchReport, metaReady]);

  const shiftDay = (offset: number) => {
    setSelectedDate((prev) => {
      const next = addDays(prev, offset);
      return next > todayWIB ? todayWIB : next;
    });
  };

  const legendItems = [
    { color: 'bg-emerald-500', label: 'UP' },
    { color: 'bg-rose-500', label: 'DOWN' },
    { color: 'bg-orange-400', label: 'Campuran UP/DOWN' },
    { color: 'bg-slate-200', label: 'Tidak ada data' },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Clock className="h-4 w-4 text-indigo-500" />
            <span>
              {formattedSelectedDate} (WIB) · 1 bar = 10 menit (144 bar/hari)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => shiftDay(-1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              aria-label="Hari sebelumnya"
            >
              <ChevronLeft className="h-4 w-4" />
              Sebelumnya
            </button>
            <input
              type="date"
              aria-label="Pilih tanggal laporan harian"
              value={selectedDate}
              max={todayWIB}
              onChange={(event) => {
                if (event.target.value) setSelectedDate(event.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            />
            <button
              type="button"
              onClick={() => shiftDay(1)}
              disabled={selectedDate >= todayWIB}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Hari berikutnya"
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
          <p className="text-xs text-slate-500">Memuat laporan harian...</p>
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
                  <div className="grid min-w-[960px] grid-cols-[repeat(24,minmax(0,1fr))] gap-1.5">
                    {Array.from({ length: HOURS_PER_DAY }, (_, hour) => (
                      <div key={hour} className="min-w-0">
                        <div className="mb-1.5 text-center text-[10px] font-medium text-slate-500 tabular-nums">
                          {String(hour).padStart(2, '0')}
                        </div>
                        <div
                          className="grid grid-cols-6 gap-[2px]"
                          aria-label={`Pukul ${String(hour).padStart(2, '0')}:00 WIB: 6 slot per 10 menit`}
                        >
                          {Array.from({ length: SLOTS_PER_HOUR }, (_, slotInHour) => {
                            const status = report.slots[hour * SLOTS_PER_HOUR + slotInHour];
                            if (!status) return null;
                            const rangeLabel = formatSlotRange(hour, slotInHour);
                            const avgResp =
                              status.responseSamples > 0
                                ? formatResponseTime(status.responseSum / status.responseSamples)
                                : null;

                            let detailLabel = 'Tidak ada data pengecekan';
                            if (status.totalChecks > 0) {
                              const parts = [
                                `${status.totalChecks} cek: ${status.upChecks} UP, ${status.downChecks} DOWN`,
                              ];
                              if (avgResp) parts.push(`Avg ${avgResp}`);
                              if (status.lastError) parts.push(`Error: ${status.lastError}`);
                              detailLabel = parts.join(' · ');
                            }

                            return (
                              <span
                                key={slotInHour}
                                title={`${formattedSelectedDate}, ${rangeLabel} · ${detailLabel}`}
                                aria-label={`${rangeLabel}, ${detailLabel}`}
                                className={`h-6 min-w-[3px] rounded-sm ${getSlotColor(status)}`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex justify-between border-t border-slate-100 pt-2 text-[10px] text-slate-400">
                    <span>00.00 WIB</span>
                    <span>12.00 WIB</span>
                    <span>23.50 WIB</span>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
      <p className="text-[11px] text-slate-500">
        Setiap jam dibagi menjadi 6 bar (interval 10 menit) sehingga 1 hari terdiri dari 144 bar (00.00–23.59 WIB).
      </p>
    </div>
  );
}
