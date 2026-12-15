export interface Owner {
  id: string;
  name: string;
  organization: string;
  email: string;
  phone: string;
  telegramChatId: string;
  createdAt: number;
}

export type OwnerInput = Omit<Owner, 'id' | 'createdAt'>;

export interface Website {
  id: string;
  ownerId: string;
  name: string;
  url: string;
  active: boolean;
  createdAt: number;
}

export type WebsiteInput = Omit<Website, 'id' | 'createdAt'>;

export interface CurrentStatus {
  isUp: boolean;
  httpCode: number | null;
  responseTimeMs: number;
  lastChecked: number;
  error: string | null;
}

export interface LogEntry {
  isUp: boolean;
  httpCode: number | null;
  responseTimeMs: number;
  error: string | null;
}

export type DailyLogs = Record<string, LogEntry>;
export type WebsiteLogsByDate = Record<string, DailyLogs>;

export interface WebsiteReportRow {
  websiteId: string;
  websiteName: string;
  url: string;
  ownerName: string;
  ownerOrganization: string;
  totalChecks: number;
  upCount: number;
  downCount: number;
  uptimePercent: number | null;
  downtimeMinutes: number;
  avgResponseTimeMs: number | null;
}

export interface MonthlyReportRow {
  monthIndex: number;
  monthName: string;
  upCount: number;
  downCount: number;
  totalChecks: number;
  uptimePercent: number | null;
}

export interface TestUrlResult {
  isUp: boolean;
  httpCode: number | null;
  responseTimeMs: number;
  error: string | null;
  checkedAt: number;
}
