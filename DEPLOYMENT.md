# Panduan Deployment — Sistem Monitoring Uptime Website (PulseWatch)

Dokumen ini berisi langkah-langkah lengkap untuk mengonfigurasi, men-deploy, dan memverifikasi sistem monitoring uptime website di ekosistem **Firebase**.

---

## 1. Prasyarat

Pastikan perangkat Anda sudah terpasang:
- **Node.js 20+** (disarankan LTS) & `npm`
- **Firebase CLI** (`npm install -g firebase-tools`)
- Akun **Google / Firebase**
- Akun **Telegram** (untuk membuat Bot notifikasi)

> **Catatan untuk pengguna Windows PowerShell:** Jika muncul error `running scripts is disabled` saat menjalankan `npm` atau `firebase`, gunakan **Command Prompt (CMD)**, **Git Bash**, atau ganti perintah dengan `npm.cmd` dan `firebase.cmd`.

---

## 2. Konfigurasi di Firebase Console

Buka [Firebase Console](https://console.firebase.google.com/) dan lakukan langkah berikut:

### A. Buat Proyek & Aktifkan Paket Blaze
1. Klik **Add project** dan buat proyek baru (misalnya `uptime-monitor-prod`).
2. Di pojok kiri bawah, klik **Upgrade** dan aktifkan paket **Blaze (Pay as you go)**.
   - *Wajib* karena Cloud Functions v2 (Scheduler) dan *outbound HTTP fetch* ke website eksternal hanya aktif di paket Blaze.
   - Paket Blaze tetap memiliki kuota gratis (*free tier*) bulanan yang sangat cukup untuk skala puluhan hingga ratusan website.

### B. Aktifkan Firebase Authentication & Daftarkan Admin
1. Masuk ke menu **Build → Authentication → Get started**.
2. Pada tab **Sign-in method**, aktifkan **Email/Password** lalu klik **Save**.
3. Pindah ke tab **Users** → klik **Add user** untuk membuat akun admin pertama (email & password ini digunakan untuk login ke dashboard), lalu salin **User UID**-nya.
4. Daftarkan UID admin tersebut ke node `/admins/<UID>: true` pada Realtime Database (via Firebase Console atau CLI: `firebase database:set /admins/<UID> --data "true" --force`) agar akun tersebut memiliki hak akses dashboard. Tanpa entri di `/admins`, akun yang login akan ditolak oleh Security Rules.

### C. Aktifkan Realtime Database (RTDB)
1. Masuk ke menu **Build → Realtime Database → Create Database**.
2. Pilih lokasi server terdekat, misalnya **Singapore (`asia-southeast1`)**.
3. Pilih **Start in locked mode** lalu klik **Enable** (security rules akan otomatis diterapkan saat deploy dari `database.rules.json`).
4. Catat **Database URL** (contoh: `https://nama-proyek-default-rtdb.asia-southeast1.firebasedatabase.app`).

### D. Daftarkan Web App (Ambil Kredensial Frontend)
1. Klik ikon **Gear (Project Settings)** → tab **General** → bagian **Your apps**.
2. Klik ikon **Web (`</>`)**, beri nama aplikasi (misal `PulseWatch Web`), lalu klik **Register app**.
3. Catat blok `firebaseConfig` yang muncul, lalu petakan setiap field (tanpa tanda kutip `"`) ke file `web/.env`:

| Field di `firebaseConfig` | Variabel di `web/.env` |
| :--- | :--- |
| `apiKey` | `VITE_FIREBASE_API_KEY` |
| `authDomain` | `VITE_FIREBASE_AUTH_DOMAIN` |
| `databaseURL` | `VITE_FIREBASE_DATABASE_URL` |
| `projectId` | `VITE_FIREBASE_PROJECT_ID` |
| `storageBucket` | `VITE_FIREBASE_STORAGE_BUCKET` |
| `messagingSenderId` | `VITE_FIREBASE_MESSAGING_SENDER_ID` |
| `appId` | `VITE_FIREBASE_APP_ID` |

> **Tips Uji Lokal (sebelum `firebase deploy`):** Jalankan `firebase deploy --only database` dan pastikan UID admin sudah terdaftar di `/admins/<UID>: true`. Jangan gunakan `.read: "auth != null"` / `.write: "auth != null"` di root database karena akan memicu peringatan keamanan Firebase.

---

## 3. Persiapan Telegram Bot (Notifikasi DOWN / RECOVERED)

1. Buka Telegram dan cari **`@BotFather`**.
2. Kirim perintah `/newbot`, lalu ikuti instruksi untuk memberi nama dan username bot.
3. Simpan **HTTP API Token** yang diberikan `@BotFather` (akan digunakan sebagai `TELEGRAM_BOT_TOKEN`).
4. **Penting:** Setiap penerima notifikasi (pribadi) wajib membuka bot yang baru dibuat lalu menekan tombol **Start** agar bot diizinkan mengirim pesan.
5. Untuk mendapatkan **Chat ID**:
   - **Chat ID Pribadi (Pemilik Website):** Buka **`@userinfobot`** di Telegram, tekan **Start**, lalu catat angka **Id**. Masukkan angka ini pada menu **Pemilik Website** di dashboard.
   - **Chat ID Grup Default (Opsional):** Tambahkan bot Anda ke grup Telegram, kirim 1 pesan di grup, lalu buka `https://api.telegram.org/bot<TOKEN_BOT_ANDA>/getUpdates` di browser dan cari nilai `"chat": {"id": -100...}`.

---

## 4. Konfigurasi Proyek di Lokal

Jalankan perintah berikut di direktori root proyek (`c:\xampp\htdocs\monitoring`):

### A. Login Firebase & Atur Project ID
```bash
firebase login
```
Buka file `.firebaserc` dan ganti `your-firebase-project-id` dengan **Project ID** Firebase Anda:
```json
{
  "projects": {
    "default": "nama-project-id-anda"
  }
}
```

### B. Konfigurasi Environment Frontend (`web/.env`)
Salin `web/.env.example` menjadi `web/.env`:
```bash
copy web\.env.example web\.env
```
Buka `web/.env` lalu isi seluruh nilai dari langkah **2D**:
```env
VITE_FIREBASE_API_KEY=AIzaSy...
VITE_FIREBASE_AUTH_DOMAIN=nama-proyek.firebaseapp.com
VITE_FIREBASE_DATABASE_URL=https://nama-proyek-default-rtdb.asia-southeast1.firebasedatabase.app
VITE_FIREBASE_PROJECT_ID=nama-proyek
VITE_FIREBASE_STORAGE_BUCKET=nama-proyek.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef123456
```

### C. Konfigurasi Environment & Secret Backend (`functions/`)
1. Salin `functions/.env.example` menjadi `functions/.env`:
   ```bash
   copy functions\.env.example functions\.env
   ```
   Lalu isi variabel yang dibutuhkan di `functions/.env`:
   - *(Opsional)* `DEFAULT_GROUP_CHAT_ID=-1001234567890` untuk grup Telegram pusat.
   - **Backup Email (SMTP):** isi `SMTP_HOST` (misal `smtp.gmail.com`), `SMTP_PORT` (`465`), `SMTP_USER`, `SMTP_PASS` (untuk Gmail gunakan **App Password** 16 karakter dari [Google Account → App Passwords](https://myaccount.google.com/apppasswords)), `SMTP_FROM`, dan *(opsional)* `DEFAULT_ALERT_EMAIL` (bisa dipisah koma). Selain `DEFAULT_ALERT_EMAIL`, email milik PIC pada menu **Pemilik Website** juga otomatis menerima backup notifikasi.
   - *(Opsional)* **Arsip Log Otomatis (`> 1 tahun`) ke Shared Hosting (Berbasis Queue):** isi `BACKUP_WEBHOOK_URL`, `BACKUP_WEBHOOK_TOKEN` *(wajib untuk keamanan webhook hapus)*, `LOG_RETENTION_DAYS` (default `365`), dan `BACKUP_BATCH_DAYS` (default `30`). Cloud Function `archiveOldLogs` berjalan setiap hari jam 02:00 WIB untuk mengirim log `> 1 tahun` ke endpoint queue Anda, lalu queue worker memanggil webhook `confirmArchiveDelete` (dengan header `X-Backup-Token`) setelah data tersimpan di DB tujuan agar log terkait dihapus dari Firebase RTDB.

2. Simpan **Telegram Bot Token** secara aman ke Firebase Secret Manager:
   ```bash
   firebase functions:secrets:set TELEGRAM_BOT_TOKEN
   ```
   Tempel token dari `@BotFather` saat diminta, lalu tekan **Enter**.

---

## 5. Instalasi Dependensi, Build & Deploy

### A. Install Dependensi Backend & Frontend
```bash
cd functions
npm install
cd ../web
npm install
```

### B. Build Aplikasi Frontend
```bash
npm run build
cd ..
```
Pastikan folder `web/dist` berhasil terbentuk tanpa error TypeScript maupun Vite.

### C. Deploy ke Firebase
Deploy seluruh layanan (Database Rules, Cloud Functions, dan Hosting) sekaligus:
```bash
firebase deploy
```

Atau deploy secara parsial jika di kemudian hari Anda hanya mengubah bagian tertentu:
- **Hanya Frontend (Hosting):** `cd web && npm run build && cd .. && firebase deploy --only hosting`
- **Hanya Backend (Functions):** `firebase deploy --only functions`
- **Hanya Database Rules:** `firebase deploy --only database`

Setelah selesai, terminal akan menampilkan **Hosting URL** aplikasi Anda (contoh: `https://nama-proyek.web.app`).

---

## 6. Verifikasi Pasca-Deploy

1. **Login Dashboard:** Buka Hosting URL di browser dan login menggunakan akun admin dari langkah **2B**.
2. **Tambah Data Awal:**
   - Buka menu **Pemilik Website** → tambahkan minimal 1 PIC (isikan Telegram Chat ID jika ingin menerima alert pribadi).
   - Buka menu **Master Website** → tambahkan 1 website aktif (misalnya `https://google.com`), lalu klik tombol **Test URL** untuk memastikan Cloud Function `testWebsiteUrl` berjalan normal.
3. **Uji Jadwal Otomatis (Tanpa Menunggu 10 Menit):**
   - Buka [Google Cloud Scheduler Console](https://console.cloud.google.com/cloudscheduler) pada proyek Firebase Anda.
   - Cari job **`firebase-schedule-checkWebsites-asia-southeast2`**.
   - Klik ikon titik tiga (`⋮`) → pilih **Force run**.
   - Kembali ke menu **Dashboard** — status website, HTTP code, *response time*, dan waktu cek WIB akan langsung muncul secara *real-time*.
4. **Uji Notifikasi Telegram:**
   - Tambahkan 1 website dummy dengan URL yang tidak valid/mati (misal `https://domain-tidak-ada-12345.invalid`), aktifkan monitoring, lalu jalankan **Force run** di Cloud Scheduler.
   - Bot Telegram akan langsung mengirim pesan `🔴 WEBSITE DOWN`.

---

## 7. Troubleshooting Umum

| Kendala | Penyebab & Solusi |
| :--- | :--- |
| Error `Blaze plan required` saat deploy functions | Proyek masih di paket Spark. Upgrade ke paket Blaze di Firebase Console. |
| Notifikasi Telegram tidak masuk | Pastikan `TELEGRAM_BOT_TOKEN` sudah di-set via `firebase functions:secrets:set`, `DEFAULT_GROUP_CHAT_ID` / `telegramChatId` pemilik benar, dan penerima sudah menekan **Start** pada bot. Cek detail log dengan `firebase functions:log`. |
| Tombol **Test URL** gagal | Pastikan `firebase deploy --only functions` sudah berhasil dan region function tetap `asia-southeast2` (Jakarta). |
| Halaman blank / error konfigurasi | Periksa kembali isi `web/.env`, pastikan tidak ada spasi ekstra, lalu jalankan ulang `npm run build` di folder `web/` sebelum `firebase deploy --only hosting`. |
| Melihat log eksekusi Cloud Functions | Jalankan `firebase functions:log --only checkWebsites` dari root proyek. |
