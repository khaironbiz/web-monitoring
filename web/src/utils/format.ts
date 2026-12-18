const WIB_TIMEZONE = 'Asia/Jakarta';
const WIB_DATE_HOUR_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: WIB_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * Format timestamp (ms) ke tanggal & waktu WIB (contoh: 15 Des 2026, 09:30:12 WIB)
 */
export function formatDateTimeWIB(timestampMs?: number | null): string {
  if (!timestampMs) return '—';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timestampMs));
  return `${formatted} WIB`;
}

/**
 * Format waktu relatif singkat dalam bahasa Indonesia (contoh: "2 menit lalu")
 */
export function formatRelativeTime(timestampMs?: number | null): string {
  if (!timestampMs) return 'Belum dicek';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} hari lalu`;
}

/**
 * Mengembalikan tahun saat ini (zona waktu WIB)
 */
export function getCurrentYearWIB(): number {
  const yearStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TIMEZONE,
    year: 'numeric',
  }).format(new Date());
  return Number(yearStr);
}

/**
 * Mengembalikan tanggal hari ini format YYYY-MM-DD (zona waktu WIB)
 */
export function getTodayWIB(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getDateAndHourWIB(timestampMs: number): {
  dateKey: string;
  hour: number;
} {
  const { dateKey, hour } = getDateHourMinuteWIB(timestampMs);
  return { dateKey, hour };
}

export function getDateHourMinuteWIB(timestampMs: number): {
  dateKey: string;
  hour: number;
  minute: number;
} {
  const parts = WIB_DATE_HOUR_FORMATTER.formatToParts(new Date(timestampMs));
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = part.value;
  }
  return {
    dateKey: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

/**
 * Mengembalikan tanggal N hari lalu format YYYY-MM-DD (zona waktu WIB)
 */
export function getDaysAgoWIB(days: number): string {
  const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Format durasi menit menjadi teks mudah dibaca (contoh: "1 jam 20 mnt" atau "30 mnt")
 */
export function formatDurationMinutes(minutes: number): string {
  if (minutes <= 0) return '0 mnt';
  if (minutes < 60) return `${minutes} mnt`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hours < 24) {
    return rem > 0 ? `${hours} jam ${rem} mnt` : `${hours} jam`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} hari ${remHours} jam` : `${days} hari`;
}

/**
 * Format response time ms
 */
export function formatResponseTime(ms?: number | null): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

/**
 * Validasi format URL (wajib http:// atau https://)
 */
export function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Escape satu sel CSV agar aman dibuka di Excel & Google Sheets
 */
function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Unduh array data sebagai file CSV (dengan UTF-8 BOM)
 */
export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
