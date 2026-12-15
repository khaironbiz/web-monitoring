import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { onValue, push, ref, remove, set, update } from 'firebase/database';
import { httpsCallable } from 'firebase/functions';
import {
  CalendarRange,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Globe,
  Loader2,
  Play,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { db, functions } from '../firebase';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../context/ToastContext';
import { formatResponseTime, isValidHttpUrl } from '../utils/format';
import type {
  CurrentStatus,
  Owner,
  TestUrlResult,
  Website,
  WebsiteInput,
} from '../types';

type ActiveFilter = 'all' | 'active' | 'inactive';

const emptyForm: WebsiteInput = {
  ownerId: '',
  name: '',
  url: '',
  active: true,
};

export function Websites() {
  const { showToast } = useToast();
  const [websites, setWebsites] = useState<Website[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [statusMap, setStatusMap] = useState<Record<string, CurrentStatus>>({});
  const [loading, setLoading] = useState(true);

  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal Create/Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingWebsite, setEditingWebsite] = useState<Website | null>(null);
  const [form, setForm] = useState<WebsiteInput>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Test URL state (both modal & per-row)
  const [testingModalUrl, setTestingModalUrl] = useState(false);
  const [modalTestResult, setModalTestResult] = useState<TestUrlResult | null>(null);
  const [testingRowId, setTestingRowId] = useState<string | null>(null);

  // Modal Delete
  const [deleteTarget, setDeleteTarget] = useState<Website | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    const unsubWeb = onValue(ref(db, 'websites'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Website, 'id'>>;
      const list: Website[] = Object.entries(data)
        .map(([id, item]) => ({ id, ...item }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      setWebsites(list);
      setLoading(false);
    });

    const unsubOwners = onValue(ref(db, 'owners'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Owner, 'id'>>;
      const list: Owner[] = Object.entries(data)
        .map(([id, item]) => ({ id, ...item }))
        .sort((a, b) => a.name.localeCompare(b.name));
      setOwners(list);
    });

    const unsubStatus = onValue(ref(db, 'current_status'), (snap) => {
      setStatusMap((snap.val() || {}) as Record<string, CurrentStatus>);
    });

    return () => {
      unsubWeb();
      unsubOwners();
      unsubStatus();
    };
  }, []);

  const ownersMap = useMemo(() => {
    const map: Record<string, Owner> = {};
    for (const o of owners) map[o.id] = o;
    return map;
  }, [owners]);

  const filteredWebsites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return websites.filter((site) => {
      if (activeFilter === 'active' && !site.active) return false;
      if (activeFilter === 'inactive' && site.active) return false;
      if (!q) return true;
      const owner = ownersMap[site.ownerId];
      return (
        site.name.toLowerCase().includes(q) ||
        site.url.toLowerCase().includes(q) ||
        (owner?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [websites, activeFilter, searchQuery, ownersMap]);

  const openAddModal = () => {
    setEditingWebsite(null);
    setForm({
      ...emptyForm,
      ownerId: owners[0]?.id ?? '',
    });
    setFormError(null);
    setModalTestResult(null);
    setModalOpen(true);
  };

  const openEditModal = (site: Website) => {
    setEditingWebsite(site);
    setForm({
      ownerId: site.ownerId || '',
      name: site.name || '',
      url: site.url || '',
      active: Boolean(site.active),
    });
    setFormError(null);
    setModalTestResult(null);
    setModalOpen(true);
  };

  const handleToggleActive = async (site: Website) => {
    if (!db) return;
    const nextActive = !site.active;
    try {
      await update(ref(db, `websites/${site.id}`), { active: nextActive });
      showToast(
        `Monitoring "${site.name}" ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'info'
      );
    } catch {
      showToast('Gagal mengubah status aktif website.', 'error');
    }
  };

  const runTestUrl = async (urlToTest: string): Promise<TestUrlResult | null> => {
    if (!isValidHttpUrl(urlToTest)) {
      showToast('Format URL tidak valid. Gunakan awalan http:// atau https://', 'error');
      return null;
    }
    if (!functions) {
      showToast('Firebase Functions belum terkonfigurasi.', 'error');
      return null;
    }

    try {
      const callable = httpsCallable<{ url: string }, TestUrlResult>(
        functions,
        'testWebsiteUrl'
      );
      const res = await callable({ url: urlToTest.trim() });
      return res.data;
    } catch {
      showToast(
        'Gagal memanggil Cloud Function testWebsiteUrl. Pastikan functions sudah di-deploy.',
        'error'
      );
      return null;
    }
  };

  const handleTestModalUrl = async () => {
    setTestingModalUrl(true);
    setModalTestResult(null);
    const result = await runTestUrl(form.url);
    if (result) {
      setModalTestResult(result);
    }
    setTestingModalUrl(false);
  };

  const handleTestRowUrl = async (site: Website) => {
    setTestingRowId(site.id);
    const result = await runTestUrl(site.url);
    if (result) {
      if (result.isUp) {
        showToast(
          `${site.name}: UP (HTTP ${result.httpCode ?? 200}, ${result.responseTimeMs} ms)`,
          'success'
        );
      } else {
        showToast(
          `${site.name}: DOWN (${result.error || `HTTP ${result.httpCode}`})`,
          'error'
        );
      }
    }
    setTestingRowId(null);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!db) return;

    const trimmedName = form.name.trim();
    const trimmedUrl = form.url.trim();

    if (!trimmedName) {
      setFormError('Nama layanan wajib diisi.');
      return;
    }
    if (!isValidHttpUrl(trimmedUrl)) {
      setFormError('URL harus valid dan diawali dengan http:// atau https://');
      return;
    }
    if (!form.ownerId) {
      setFormError('Silakan pilih pemilik website terlebih dahulu.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload: WebsiteInput = {
        ownerId: form.ownerId,
        name: trimmedName,
        url: trimmedUrl,
        active: form.active,
      };

      if (editingWebsite) {
        await update(ref(db, `websites/${editingWebsite.id}`), payload);
        showToast(`Website "${trimmedName}" berhasil diperbarui.`, 'success');
      } else {
        const newRef = push(ref(db, 'websites'));
        await set(newRef, {
          ...payload,
          createdAt: Date.now(),
        });
        showToast(`Website "${trimmedName}" berhasil ditambahkan.`, 'success');
      }
      setModalOpen(false);
    } catch {
      setFormError('Gagal menyimpan website. Silakan coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!db || !deleteTarget) return;
    setDeleting(true);
    try {
      await remove(ref(db, `websites/${deleteTarget.id}`));
      await remove(ref(db, `current_status/${deleteTarget.id}`));
      showToast(`Website "${deleteTarget.name}" berhasil dihapus.`, 'success');
      setDeleteTarget(null);
    } catch {
      showToast('Gagal menghapus website.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const activeCount = websites.filter((w) => w.active).length;
  const inactiveCount = websites.length - activeCount;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="inline-flex rounded-xl bg-white p-1 shadow-2xs ring-1 ring-slate-200/80 self-start">
            {(
              [
                { id: 'all', label: `Semua (${websites.length})` },
                { id: 'active', label: `Aktif (${activeCount})` },
                { id: 'inactive', label: `Nonaktif (${inactiveCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  activeFilter === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama layanan, URL, pemilik..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-3.5 text-xs text-slate-900 placeholder:text-slate-400 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700 transition-colors cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Tambah Website
        </button>
      </div>

      {/* Table Card */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-slate-200/80 overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="text-xs text-slate-500">Memuat daftar website...</p>
          </div>
        ) : websites.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
              <Globe className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Belum ada website terdaftar
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Daftarkan URL layanan website yang ingin Anda pantau secara berkala.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Tambah Website Pertama
            </button>
          </div>
        ) : filteredWebsites.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Tidak ada website yang sesuai dengan filter Anda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 pl-6 pr-3">Nama Layanan</th>
                  <th className="px-3 py-3.5">URL Target</th>
                  <th className="px-3 py-3.5">Pemilik</th>
                  <th className="px-3 py-3.5">Status Terakhir</th>
                  <th className="px-3 py-3.5">Monitoring</th>
                  <th className="py-3.5 pl-3 pr-6 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredWebsites.map((site) => {
                  const owner = ownersMap[site.ownerId];
                  const status = statusMap[site.id];
                  const isTesting = testingRowId === site.id;

                  return (
                    <tr key={site.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-4 pl-6 pr-3">
                        <p className="font-semibold text-slate-900">{site.name}</p>
                      </td>
                      <td className="px-3 py-4">
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-mono text-xs text-indigo-600 hover:text-indigo-800 hover:underline max-w-[260px]"
                        >
                          <span className="truncate">{site.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </td>
                      <td className="px-3 py-4">
                        <p className="text-xs font-medium text-slate-800">
                          {owner?.name ?? 'Belum dipilih'}
                        </p>
                        {owner?.organization && (
                          <p className="text-[11px] text-slate-500">
                            {owner.organization}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-4">
                        <StatusBadge isUp={site.active ? status?.isUp : null} size="sm" label={!site.active ? 'Dijeda' : undefined} />
                      </td>
                      <td className="px-3 py-4">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={site.active}
                          onClick={() => handleToggleActive(site)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            site.active ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                          title={site.active ? 'Nonaktifkan monitoring' : 'Aktifkan monitoring'}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                              site.active ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </td>
                      <td className="py-4 pl-3 pr-6 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleTestRowUrl(site)}
                            disabled={isTesting}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50 transition-colors cursor-pointer"
                            title="Uji konektivitas URL sekarang"
                          >
                            {isTesting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                            <span className="hidden xl:inline">Test</span>
                          </button>
                          <Link
                            to={`/reports/annual?websiteId=${site.id}`}
                            className="rounded-lg p-2 text-slate-500 hover:bg-violet-50 hover:text-violet-600 transition-colors"
                            title="Lihat laporan tahunan"
                          >
                            <CalendarRange className="h-4 w-4" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => openEditModal(site)}
                            className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 transition-colors cursor-pointer"
                            title="Edit website"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(site)}
                            className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                            title="Hapus website"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Tambah / Edit Website */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingWebsite ? 'Edit Website' : 'Tambah Website Baru'}
        description="Website aktif akan dicek otomatis setiap 10 menit oleh Cloud Functions."
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Pemilik Website <span className="text-rose-500">*</span>
            </label>
            {owners.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Belum ada data pemilik.{' '}
                <Link to="/owners" className="font-semibold underline">
                  Tambah Pemilik terlebih dahulu
                </Link>
                .
              </div>
            ) : (
              <select
                required
                value={form.ownerId}
                onChange={(e) => setForm({ ...form, ownerId: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
              >
                <option value="">-- Pilih Pemilik --</option>
                {owners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                    {owner.organization ? ` (${owner.organization})` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Nama Layanan <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Contoh: Portal Utama Perusahaan"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              URL Website <span className="text-rose-500">*</span>
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                required
                value={form.url}
                onChange={(e) => {
                  setForm({ ...form, url: e.target.value });
                  setModalTestResult(null);
                }}
                placeholder="https://contoh.com"
                className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
              />
              <button
                type="button"
                onClick={handleTestModalUrl}
                disabled={testingModalUrl || !form.url.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              >
                {testingModalUrl ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                Test URL
              </button>
            </div>

            {modalTestResult && (
              <div
                className={`mt-2.5 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
                  modalTestResult.isUp
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                    : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20'
                }`}
              >
                {modalTestResult.isUp ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {modalTestResult.isUp
                    ? `UP — HTTP ${modalTestResult.httpCode ?? 200} (${formatResponseTime(
                        modalTestResult.responseTimeMs
                      )})`
                    : `DOWN — ${
                        modalTestResult.error || `HTTP ${modalTestResult.httpCode}`
                      }`}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">Aktifkan Monitoring</p>
              <p className="text-[11px] text-slate-500">
                Pengecekan otomatis setiap 10 menit & notifikasi Telegram
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.active}
              onClick={() => setForm({ ...form, active: !form.active })}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                form.active ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                  form.active ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || owners.length === 0}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving
                ? 'Menyimpan...'
                : editingWebsite
                ? 'Simpan Perubahan'
                : 'Tambah Website'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Website"
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              Apakah Anda yakin ingin menghapus website{' '}
              <strong className="text-slate-900">{deleteTarget.name}</strong> (
              <span className="font-mono text-xs">{deleteTarget.url}</span>)? Status
              terkini akan ikut dihapus dari dashboard.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
