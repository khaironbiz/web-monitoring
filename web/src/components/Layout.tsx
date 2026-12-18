import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { onValue, ref } from 'firebase/database';
import {
  Activity,
  BarChart3,
  Calendar,
  CalendarDays,
  CalendarRange,
  Clock,
  Globe,
  LogOut,
  Menu,
  Moon,
  Radio,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import type { CurrentStatus, Website } from '../types';

const navItems = [
  { to: '/', label: 'Dashboard', icon: Activity, end: true },
  { to: '/websites', label: 'Master Website', icon: Globe, end: false },
  { to: '/owners', label: 'Pemilik Website', icon: Users, end: false },
  { to: '/reports', label: 'Laporan Uptime', icon: BarChart3, end: true },
  { to: '/reports/daily', label: 'Laporan Harian', icon: Clock, end: false },
  { to: '/reports/weekly', label: 'Laporan Mingguan', icon: CalendarDays, end: false },
  { to: '/reports/monthly', label: 'Laporan Bulanan', icon: Calendar, end: false },
  { to: '/reports/annual', label: 'Laporan Tahunan', icon: CalendarRange, end: false },
];

const pageTitles: Record<string, { title: string; subtitle: string }> = {
  '/': {
    title: 'Dashboard Real-time',
    subtitle: 'Pantau ketersediaan dan performa seluruh website secara langsung',
  },
  '/websites': {
    title: 'Master Website',
    subtitle: 'Kelola daftar layanan website yang dipantau setiap 10 menit',
  },
  '/owners': {
    title: 'Pemilik Website',
    subtitle: 'Kelola kontak PIC dan Telegram Chat ID penerima notifikasi',
  },
  '/reports': {
    title: 'Laporan Uptime',
    subtitle: 'Analisis SLA, estimasi downtime, dan ekspor laporan CSV',
  },
  '/reports/annual': {
    title: 'Laporan Tahunan',
    subtitle: 'Rekap bulanan (Januari s/d Desember) per website berdasarkan tahun',
  },
  '/reports/monthly': {
    title: 'Laporan Bulanan',
    subtitle: 'Rekap uptime dan rata-rata response time per 4 jam untuk setiap website',
  },
  '/reports/weekly': {
    title: 'Laporan Mingguan',
    subtitle: 'Riwayat uptime per jam untuk setiap website selama seminggu',
  },
  '/reports/daily': {
    title: 'Laporan Harian',
    subtitle: 'Riwayat uptime per 10 menit (144 bar) untuk setiap website dalam sehari',
  },
};

export function Layout() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [downCount, setDownCount] = useState<number>(0);
  const [activeCount, setActiveCount] = useState<number>(0);

  useEffect(() => {
    if (!db) return;

    let websitesMap: Record<string, Omit<Website, 'id'>> = {};
    let statusMap: Record<string, CurrentStatus> = {};

    const recompute = () => {
      const activeIds = Object.entries(websitesMap)
        .filter(([, w]) => w && w.active)
        .map(([id]) => id);
      setActiveCount(activeIds.length);
      const downs = activeIds.filter((id) => statusMap[id]?.isUp === false).length;
      setDownCount(downs);
    };

    const unsubWeb = onValue(ref(db, 'websites'), (snap) => {
      websitesMap = snap.val() || {};
      recompute();
    });

    const unsubStatus = onValue(ref(db, 'current_status'), (snap) => {
      statusMap = snap.val() || {};
      recompute();
    });

    return () => {
      unsubWeb();
      unsubStatus();
    };
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const currentMeta = pageTitles[location.pathname] ?? pageTitles['/'];

  const SidebarContent = () => (
    <div className="flex h-full flex-col bg-slate-950 text-slate-300 dark:border-r dark:border-slate-800/80">
      {/* Brand */}
      <div className="flex h-16 items-center gap-3 px-5 border-b border-white/10">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/25">
          <Radio className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight text-white truncate">
            PulseWatch
          </p>
          <p className="text-[11px] text-slate-400 truncate">Uptime Monitor</p>
        </div>
      </div>

      {/* Live System Health Pill */}
      <div className="px-4 pt-5 pb-2">
        <div
          className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-medium border ${
            downCount > 0
              ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
          }`}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                downCount > 0 ? 'bg-rose-400' : 'bg-emerald-400'
              }`}
            />
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                downCount > 0 ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            />
          </span>
          <span className="truncate">
            {activeCount === 0
              ? 'Belum ada website aktif'
              : downCount > 0
              ? `${downCount} Layanan DOWN`
              : 'Semua Sistem Normal'}
          </span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 px-3 py-3">
        <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Menu Utama
        </p>
        {navItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setMobileMenuOpen(false)}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
                isActive
                  ? 'bg-white/10 text-white shadow-xs ring-1 ring-white/10'
                  : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    isActive
                      ? 'text-indigo-400'
                      : 'text-slate-500 group-hover:text-slate-300'
                  }`}
                />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Footer Info & Logout */}
      <div className="border-t border-white/10 p-4">
        <div className="mb-3 rounded-xl bg-white/5 px-3 py-2.5">
          <p className="text-[11px] font-medium text-slate-400">Admin Aktif</p>
          <p className="mt-0.5 text-xs font-medium text-white truncate">
            {user?.email ?? 'Administrator'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-rose-500/15 hover:border-rose-500/30 hover:text-rose-200 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Keluar
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col z-30">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative flex w-64 max-w-[80vw] flex-col z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white z-20"
              aria-label="Tutup menu"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/85 px-4 sm:px-6 lg:px-8 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 truncate">
                {currentMeta.title}
              </h1>
              <p className="hidden sm:block text-xs text-slate-500 truncate">
                {currentMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
              Interval Cek: 10 Menit
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              title={isDark ? 'Ganti ke Mode Terang' : 'Ganti ke Mode Gelap'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              {isDark ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
