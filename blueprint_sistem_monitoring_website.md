# Blueprint & Spesifikasi Teknis: Sistem Monitoring Uptime Website

Dokumen ini dirancang sebagai acuan kerja (*Single Source of Truth*) bagi agen AI untuk membangun sistem monitoring website secara *end-to-end* di ekosistem Firebase.

---

## 1. Ringkasan Proyek & Tech Stack

Sistem ini memantau ketersediaan (*uptime*) halaman website secara otomatis setiap 10 menit, menyimpan status terkini serta riwayat log harian, menampilkan dashboard *real-time* beserta laporan *uptime*, dan mengirim notifikasi Telegram saat terjadi perubahan status (*DOWN* / *RECOVERED*).

* **Frontend:** React (Vite + TypeScript) + Tailwind CSS + Lucide Icons
* **Backend / Scheduler:** Cloud Functions for Firebase (v2, Node.js 20+)
* **Database:** Firebase Realtime Database (RTDB)
* **Autentikasi:** Firebase Authentication (Email/Password untuk Admin)
* **Hosting:** Firebase Hosting
* **Notifikasi:** Telegram Bot API (menggunakan `fetch` bawaan Node.js & Firebase Secrets)

---

## 2. Struktur Folder Proyek

```text
uptime-monitor/
├── firebase.json
├── .firebaserc
├── database.rules.json
├── functions/
│   ├── package.json
│   └── index.js                 # Scheduled function (auto-check + Telegram)
└── web/                         # Aplikasi Frontend (Vite + React + TS)
    ├── package.json
    ├── vite.config.ts
    ├── index.html
    ├── .env.example
    └── src/
        ├── firebase.ts          # Konfigurasi Firebase SDK (Auth & RTDB)
        ├── types/
        │   └── index.ts         # Interface TypeScript (Owner, Website, Status, Log)
        ├── components/
        │   ├── Layout.tsx       # Sidebar/Navbar & tombol Logout
        │   └── StatusBadge.tsx  # Indikator UP (hijau) / DOWN (merah)
        └── pages/
            ├── Login.tsx        # Halaman login admin
            ├── Dashboard.tsx    # Ringkasan KPI & status real-time semua website
            ├── Owners.tsx       # CRUD Master Pemilik Website
            ├── Websites.tsx     # CRUD Master Website & toggle aktif/nonaktif
            └── Reports.tsx      # Laporan Uptime, filter tanggal/pemilik, Export CSV
```

---

## 3. Desain Database (Firebase Realtime Database)

### Skema JSON

```json
{
  "owners": {
    "owner_uuid_1": {
      "name": "Budi Santoso",
      "organization": "Divisi IT",
      "email": "budi@domain.com",
      "phone": "628123456789",
      "telegramChatId": "123456789",
      "createdAt": 1765763760000
    }
  },
  "websites": {
    "web_uuid_1": {
      "ownerId": "owner_uuid_1",
      "name": "Portal Utama",
      "url": "https://contoh.com",
      "active": true,
      "createdAt": 1765763760000
    }
  },
  "current_status": {
    "web_uuid_1": {
      "isUp": true,
      "httpCode": 200,
      "responseTimeMs": 215,
      "lastChecked": 1765763760000,
      "error": null
    }
  },
  "logs": {
    "web_uuid_1": {
      "2026-12-15": {
        "1765763760000": {
          "isUp": true,
          "httpCode": 200,
          "responseTimeMs": 215,
          "error": null
        }
      }
    }
  }
}
```

### Security Rules (`database.rules.json`)

Semua akses baca dan tulis dibatasi hanya untuk admin yang terautentikasi (ubah `.read` menjadi `true` pada `current_status` dan `websites` hanya jika nantinya ingin membuat halaman status publik).

```json
{
  "rules": {
    ".read": "auth != null",
    ".write": "auth != null",
    "websites": {
      ".indexOn": ["ownerId", "active"]
    },
    "logs": {
      "$webId": {
        ".indexOn": [".key"]
      }
    }
  }
}
```

---

## 4. Spesifikasi Backend (`functions/index.js`)

### Fungsi Utama: `checkWebsites`

* **Trigger:** `onSchedule("every 10 minutes")` dengan `secrets: [telegramToken]` dan `timeZone: "Asia/Jakarta"`.
* **Alur Eksekusi:**
  1. Ambil data `/websites`, `/owners`, dan `/current_status` secara paralel (`Promise.all`).
  2. Filter hanya website dengan `active === true`.
  3. Lakukan HTTP `GET` secara paralel menggunakan `Promise.allSettled` dengan `AbortController` (*timeout* **10 detik**) dan header `User-Agent: Firebase-Uptime-Monitor/1.0`.
  4. Hitung `responseTimeMs`. Website dianggap `isUp = true` jika `res.ok` (HTTP 200–299).
  5. Simpan hasil ke `current_status/{webId}` dan `logs/{webId}/{YYYY-MM-DD}/{timestamp}` menggunakan satu operasi `db.ref().update(updates)`.
* **Logika Notifikasi Telegram (Anti-Spam / *State-Change*):**
  * Ambil status sebelumnya dari `current_status/{webId}.isUp` (default `true` jika pengecekan pertama).
  * Tujuan pesan: `DEFAULT_GROUP_CHAT_ID` (dari *environment variable* / config) **dan** `owner.telegramChatId` (jika diisi). Gunakan `Set` untuk mencegah pengiriman ganda.
  * **UP → DOWN:** Kirim pesan `🔴 WEBSITE DOWN` berisi Nama Layanan, URL, Nama Pemilik, pesan Error/HTTP Code, dan waktu WIB.
  * **DOWN → DOWN:** Jangan kirim notifikasi.
  * **DOWN → UP:** Kirim pesan `🟢 WEBSITE RECOVERED` berisi Nama Layanan, URL, HTTP Code, *Response Time*, dan waktu WIB.

---

## 5. Spesifikasi Frontend (`web/`)

### A. Autentikasi (`Login.tsx`)
* Form login Email & Password menggunakan `signInWithEmailAndPassword`.
* Proteksi seluruh rute dashboard; arahkan ke `/login` jika belum terautentikasi.

### B. Dashboard Real-time (`Dashboard.tsx`)
* Gunakan listener `onValue` dari RTDB agar perubahan status tampil otomatis tanpa *refresh*.
* **Kartu KPI:** Total Website Aktif, Jumlah UP, Jumlah DOWN, Rata-rata *Response Time* (ms).
* **Tabel Status:** Nama Website, URL (klik untuk buka tab baru), Pemilik, Status Badge (UP/DOWN), HTTP Code, *Response Time*, Waktu Cek Terakhir (format WIB).
* Filter cepat berdasarkan status (Semua / UP / DOWN) dan pencarian nama/URL.

### C. Master Pemilik Website (`Owners.tsx`)
* **CRUD lengkap** (Tambah, Edit, Hapus) ke node `/owners`.
* Field: Nama Pemilik (wajib), Instansi/Divisi, Email, No. WhatsApp, Telegram Chat ID (opsional, sertakan petunjuk singkat cara cek ID via `@userinfobot`).
* Validasi sebelum hapus: cegah atau beri peringatan jika pemilik masih terhubung dengan website aktif.

### D. Master Website (`Websites.tsx`)
* **CRUD lengkap** ke node `/websites`.
* Field: Pemilik Website (*dropdown* dari `/owners`), Nama Layanan (wajib), URL (wajib, validasi format `http://` atau `https://`), Status Aktif (*toggle switch*).
* Opsional: tombol "Test URL" di form atau daftar.

### E. Laporan & Ekspor CSV (`Reports.tsx`)
* **Filter:** Rentang Tanggal (Dari Tanggal – Sampai Tanggal, default 7 hari terakhir) dan Pemilik Website (Semua / spesifik).
* **Perhitungan per Website:**
  * Total Pengecekan (`totalChecks`)
  * Total UP (`upCount`) & Total DOWN (`downCount`)
  * Persentase Uptime: `(upCount / totalChecks) * 100` (2 angka desimal)
  * Estimasi Durasi Downtime: `downCount * 10` menit
  * Rata-rata *Response Time* (ms)
* **Fitur Ekspor:** Tombol **Export CSV** yang mengunduh tabel hasil perhitungan sesuai filter aktif (format nama file: `laporan-uptime-YYYY-MM-DD.csv`).

---

## 6. Instruksi Eksekusi untuk Agen AI

Salin instruksi di bawah ini saat memerintahkan agen AI Anda:

> Bangun proyek **Sistem Monitoring Uptime Website** sesuai seluruh spesifikasi pada dokumen ini dengan urutan kerja berikut:
> 1. Inisialisasi konfigurasi Firebase (`firebase.json`, `database.rules.json`) dengan `hosting.public` diarahkan ke `web/dist` dan *rewrite* SPA ke `/index.html`.
> 2. Buat folder `functions/` (Node.js 20+, `firebase-functions` v2, `firebase-admin`) dan implementasikan fungsi `checkWebsites` lengkap dengan pengecekan paralel, pencatatan `current_status` + `logs` harian, serta notifikasi Telegram berbasis perubahan status (*state-change*).
> 3. Buat aplikasi frontend di folder `web/` menggunakan Vite + React + TypeScript + Tailwind CSS.
> 4. Implementasikan seluruh halaman (`Login`, `Dashboard`, `Owners`, `Websites`, `Reports`) dengan integrasi Firebase Auth & Realtime Database secara *real-time*.
> 5. Pastikan file konfigurasi Firebase di `web/src/firebase.ts` membaca dari variabel lingkungan (`VITE_FIREBASE_*`) dan sediakan file `.env.example`.
> 6. Jalankan `npm run build` di folder `web/` dan pastikan tidak ada error TypeScript maupun build sebelum selesai.

---

## 7. Checklist Konfigurasi & Deployment (Manual oleh Pemilik Proyek)

Setelah agen AI selesai membangun kode, lakukan langkah berikut:

1. **Firebase Console:**
   * Aktifkan paket **Blaze** (wajib untuk *Scheduled Functions* & *outbound fetch*).
   * Aktifkan **Authentication** (metode Email/Password) dan buat 1 akun admin pertama.
   * Aktifkan **Realtime Database** (pilih region terdekat, misalnya `asia-southeast1`).
2. **Environment & Secret:**
   * Salin `web/.env.example` menjadi `web/.env` lalu isi kredensial Firebase Web App.
   * Set Telegram Bot Token:
     ```bash
     firebase functions:secrets:set TELEGRAM_BOT_TOKEN
     ```
3. **Deploy:**
   ```bash
   cd web && npm run build && cd ..
   firebase deploy
   ```