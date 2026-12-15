import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { onValue, push, ref, remove, set, update } from 'firebase/database';
import {
  AlertTriangle,
  Building2,
  Edit3,
  Info,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { db } from '../firebase';
import { Modal } from '../components/Modal';
import { useToast } from '../context/ToastContext';
import type { Owner, OwnerInput, Website } from '../types';

const emptyForm: OwnerInput = {
  name: '',
  organization: '',
  email: '',
  phone: '',
  telegramChatId: '',
};

export function Owners() {
  const { showToast } = useToast();
  const [owners, setOwners] = useState<Owner[]>([]);
  const [websites, setWebsites] = useState<Website[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Modal Create/Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOwner, setEditingOwner] = useState<Owner | null>(null);
  const [form, setForm] = useState<OwnerInput>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modal Delete Confirmation
  const [deleteTarget, setDeleteTarget] = useState<Owner | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    const unsubOwners = onValue(ref(db, 'owners'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Owner, 'id'>>;
      const list: Owner[] = Object.entries(data)
        .map(([id, item]) => ({ id, ...item }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      setOwners(list);
      setLoading(false);
    });

    const unsubWebsites = onValue(ref(db, 'websites'), (snap) => {
      const data = (snap.val() || {}) as Record<string, Omit<Website, 'id'>>;
      setWebsites(Object.entries(data).map(([id, item]) => ({ id, ...item })));
    });

    return () => {
      unsubOwners();
      unsubWebsites();
    };
  }, []);

  const websiteCountByOwner = useMemo(() => {
    const map: Record<string, { total: number; active: number; names: string[] }> = {};
    for (const w of websites) {
      if (!w.ownerId) continue;
      if (!map[w.ownerId]) {
        map[w.ownerId] = { total: 0, active: 0, names: [] };
      }
      map[w.ownerId].total += 1;
      if (w.active) {
        map[w.ownerId].active += 1;
        map[w.ownerId].names.push(w.name);
      }
    }
    return map;
  }, [websites]);

  const filteredOwners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return owners;
    return owners.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        (o.organization || '').toLowerCase().includes(q) ||
        (o.email || '').toLowerCase().includes(q) ||
        (o.phone || '').toLowerCase().includes(q) ||
        (o.telegramChatId || '').toLowerCase().includes(q)
    );
  }, [owners, searchQuery]);

  const openAddModal = () => {
    setEditingOwner(null);
    setForm(emptyForm);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (owner: Owner) => {
    setEditingOwner(owner);
    setForm({
      name: owner.name || '',
      organization: owner.organization || '',
      email: owner.email || '',
      phone: owner.phone || '',
      telegramChatId: owner.telegramChatId || '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!db) return;

    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setFormError('Nama pemilik wajib diisi.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload: OwnerInput = {
        name: trimmedName,
        organization: form.organization.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        telegramChatId: form.telegramChatId.trim(),
      };

      if (editingOwner) {
        await update(ref(db, `owners/${editingOwner.id}`), payload);
        showToast(`Data pemilik "${trimmedName}" berhasil diperbarui.`, 'success');
      } else {
        const newRef = push(ref(db, 'owners'));
        await set(newRef, {
          ...payload,
          createdAt: Date.now(),
        });
        showToast(`Pemilik "${trimmedName}" berhasil ditambahkan.`, 'success');
      }
      setModalOpen(false);
    } catch {
      setFormError('Terjadi kesalahan saat menyimpan data. Silakan coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!db || !deleteTarget) return;

    const stats = websiteCountByOwner[deleteTarget.id];
    if (stats && stats.active > 0) {
      showToast(
        `Tidak dapat menghapus "${deleteTarget.name}" karena masih terhubung dengan ${stats.active} website aktif.`,
        'error'
      );
      return;
    }

    setDeleting(true);
    try {
      await remove(ref(db, `owners/${deleteTarget.id}`));
      showToast(`Pemilik "${deleteTarget.name}" berhasil dihapus.`, 'success');
      setDeleteTarget(null);
    } catch {
      showToast('Gagal menghapus data pemilik.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const targetStats = deleteTarget ? websiteCountByOwner[deleteTarget.id] : undefined;
  const hasActiveLinks = Boolean(targetStats && targetStats.active > 0);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama, instansi, email, Telegram ID..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3.5 text-xs text-slate-900 placeholder:text-slate-400 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10 transition-all"
          />
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700 transition-colors cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Tambah Pemilik
        </button>
      </div>

      {/* Table Card */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-slate-200/80 overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="text-xs text-slate-500">Memuat data pemilik...</p>
          </div>
        ) : owners.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
              <Users className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Belum ada pemilik website
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Tambahkan PIC atau penanggung jawab website lengkap dengan Email &amp; Telegram
              Chat ID agar notifikasi gangguan (Telegram &amp; backup Email) dikirim ke orang
              yang tepat.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Tambah Pemilik Pertama
            </button>
          </div>
        ) : filteredOwners.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Tidak ada pemilik yang cocok dengan pencarian Anda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 pl-6 pr-3">Pemilik & Instansi</th>
                  <th className="px-3 py-3.5">Kontak</th>
                  <th className="px-3 py-3.5">Telegram Chat ID</th>
                  <th className="px-3 py-3.5">Website Terhubung</th>
                  <th className="py-3.5 pl-3 pr-6 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredOwners.map((owner) => {
                  const stats = websiteCountByOwner[owner.id] || {
                    total: 0,
                    active: 0,
                    names: [],
                  };

                  return (
                    <tr key={owner.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-4 pl-6 pr-3">
                        <p className="font-semibold text-slate-900">{owner.name}</p>
                        {owner.organization && (
                          <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500">
                            <Building2 className="h-3 w-3 text-slate-400" />
                            {owner.organization}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-4 space-y-1">
                        {owner.email && (
                          <p className="flex items-center gap-1.5 text-xs text-slate-700">
                            <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            {owner.email}
                          </p>
                        )}
                        {owner.phone && (
                          <p className="flex items-center gap-1.5 text-xs text-slate-600 font-mono">
                            <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            {owner.phone}
                          </p>
                        )}
                        {!owner.email && !owner.phone && (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-4">
                        {owner.telegramChatId ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-2.5 py-1 font-mono text-xs font-medium text-sky-700 ring-1 ring-inset ring-sky-600/20">
                            <MessageCircle className="h-3.5 w-3.5" />
                            {owner.telegramChatId}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Belum diatur</span>
                        )}
                      </td>
                      <td className="px-3 py-4">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums">
                          {stats.total} website
                          {stats.active > 0 && (
                            <span className="text-emerald-600">({stats.active} aktif)</span>
                          )}
                        </span>
                      </td>
                      <td className="py-4 pl-3 pr-6 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(owner)}
                            className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 transition-colors cursor-pointer"
                            title="Edit pemilik"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(owner)}
                            className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                            title="Hapus pemilik"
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

      {/* Modal Tambah / Edit Pemilik */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingOwner ? 'Edit Data Pemilik' : 'Tambah Pemilik Website'}
        description="Lengkapi informasi PIC penanggung jawab untuk kebutuhan kontak & notifikasi Telegram/Email."
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Nama Pemilik <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Contoh: Budi Santoso"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Instansi / Divisi
            </label>
            <input
              type="text"
              value={form.organization}
              onChange={(e) => setForm({ ...form, organization: e.target.value })}
              placeholder="Contoh: Divisi IT Infrastruktur"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Email <span className="text-slate-400 font-normal">(Backup Notif)</span>
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="budi@domain.com"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                No. WhatsApp
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="628123456789"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Telegram Chat ID <span className="text-slate-400 font-normal">(Opsional)</span>
            </label>
            <input
              type="text"
              value={form.telegramChatId}
              onChange={(e) => setForm({ ...form, telegramChatId: e.target.value })}
              placeholder="Contoh: 123456789"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
            />
            <div className="mt-2 flex items-start gap-2 rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-600 ring-1 ring-slate-200/70">
              <Info className="h-3.5 w-3.5 text-indigo-500 shrink-0 mt-0.5" />
              <span>
                Cara cek ID Telegram: buka Telegram, cari bot{' '}
                <strong className="font-mono text-slate-800">@userinfobot</strong>, lalu
                tekan <strong>Start</strong> untuk melihat angka <em>Id</em> Anda. Pastikan
                pemilik juga sudah menekan <strong>Start</strong> pada bot monitoring Anda.
              </span>
            </div>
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
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving ? 'Menyimpan...' : editingOwner ? 'Simpan Perubahan' : 'Tambah Pemilik'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Pemilik Website"
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            {hasActiveLinks ? (
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Pemilik tidak dapat dihapus</p>
                  <p className="mt-1 leading-relaxed">
                    <strong>{deleteTarget.name}</strong> masih terhubung dengan{' '}
                    <strong>{targetStats?.active} website aktif</strong> (
                    {targetStats?.names.slice(0, 3).join(', ')}
                    {(targetStats?.names.length ?? 0) > 3 ? ', dll.' : ''}). Nonaktifkan
                    atau pindahkan pemilik website tersebut terlebih dahulu.
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-600 leading-relaxed">
                Apakah Anda yakin ingin menghapus data pemilik{' '}
                <strong className="text-slate-900">{deleteTarget.name}</strong>? Tindakan
                ini tidak dapat dibatalkan.
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {hasActiveLinks ? 'Mengerti' : 'Batal'}
              </button>
              {!hasActiveLinks && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {deleting ? 'Menghapus...' : 'Ya, Hapus'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
