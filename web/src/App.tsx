import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Owners } from './pages/Owners';
import { Websites } from './pages/Websites';
import { Reports } from './pages/Reports';
import { AnnualReport } from './pages/AnnualReport';
import { MonthlyReport } from './pages/MonthlyReport';
import { WeeklyReport } from './pages/WeeklyReport';
import { DailyReport } from './pages/DailyReport';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
        <p className="text-xs font-medium text-slate-500">Memuat sesi admin...</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Dashboard />} />
                <Route path="websites" element={<Websites />} />
                <Route path="owners" element={<Owners />} />
                <Route path="reports" element={<Reports />} />
                <Route path="reports/daily" element={<DailyReport />} />
                <Route path="reports/weekly" element={<WeeklyReport />} />
                <Route path="reports/monthly" element={<MonthlyReport />} />
                <Route path="reports/annual" element={<AnnualReport />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
