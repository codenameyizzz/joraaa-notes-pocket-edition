# Panduan Setup Sinkronisasi Google Drive (`joraaa-notes`)

`joraaa-notes` mendukung **2 cara** sinkronisasi otomatis ke Google Drive — pilih yang paling nyaman untuk Anda:

---

## Cara 1 (Paling Cepat — Tanpa OAuth / Tanpa Cloud Console): Google Drive for Desktop
Jika Anda sudah memasang aplikasi resmi **Google Drive for Desktop** di Windows (biasanya muncul sebagai drive `G:\My Drive\...`):
1. Buat folder di Google Drive Anda, misalnya `G:\My Drive\joraaa-notes`.
2. Di **joraaa-notes**, buka **Settings** → klik **SWITCH** di bagian *Local Vault* → pilih folder `G:\My Drive\joraaa-notes`.
3. Selesai! Setiap kali Anda menyimpan catatan (`.md` atau `.docx`), Google Drive for Desktop otomatis mengunggahnya saat ada internet.

---

## Cara 2 (Built-in Cloud Sync dengan Link Folder Google Drive + OAuth 2.0 PKCE)
Anda bisa langsung menempelkan **link folder Google Drive** (`https://drive.google.com/drive/folders/...`) di Settings **joraaa-notes**. Karena aturan keamanan Google tidak mengizinkan upload anonim hanya dari link publik, Anda cukup membuat **OAuth Client ID gratis** sekali saja:

### Langkah 1 — Buat Project Gratis di Google Cloud Console
1. Buka [Google Cloud Console](https://console.cloud.google.com/) dan login dengan akun Google Anda.
2. Klik pemilih project di kiri atas → **New Project** → beri nama `joraaa-notes` → **Create**.

### Langkah 2 — Aktifkan Google Drive API
1. Buka **APIs & Services → Library** → cari **Google Drive API** → klik **Enable**.

### Langkah 3 — OAuth Consent Screen
1. Buka **Google Auth Platform** (atau **APIs & Services → OAuth consent screen**) → pilih **External**.
2. Isi App Name (`joraaa-notes`) dan email Anda.
3. Pada **Test Users**, klik **+ Add Users** dan tambahkan email Gmail Anda sendiri (tidak perlu verifikasi publik).

### Langkah 4 — Buat OAuth Client ID (`Desktop app`)
1. Buka **Clients / Credentials** → **+ Create Credentials → OAuth client ID**.
2. Pilih **Application type: `Desktop app`** → **Create**.
3. Salin **Client ID** (`.apps.googleusercontent.com`) dan **Client Secret** (`GOCSPX-...`).

### Langkah 5 — Tempel Link Folder & Hubungkan di `joraaa-notes`
1. Buka folder tujuan di [Google Drive](https://drive.google.com/) lewat browser lalu salin URL-nya (mis. `https://drive.google.com/drive/folders/1AbCDef...`).
2. Di **joraaa-notes**, buka **Settings** (ikon roda gigi / strip LCD atas):
   - Tempel URL folder di kolom **GOOGLE DRIVE FOLDER LINK** (ID folder langsung terdeteksi otomatis di LCD).
   - Pastikan **INSTANT SYNC ON SAVE** dalam posisi **ON** (otomatis mengunggah perubahan ke Drive begitu Anda menyimpan catatan saat ada internet; jika offline, antrean tersimpan lokal dan diunggah saat online kembali).
   - Tempel **Client ID** & **Client Secret**, klik **SAVE CONFIG**, lalu klik **CONNECT GOOGLE DRIVE**.
3. Login di browser sekali → selesai!

> [!NOTE]
> Jika kolom **Google Drive Folder Link** dibiarkan kosong, `joraaa-notes` memakai scope minimal `drive.file` dan membuat folder `joraaa-notes Vault/` secara otomatis. Jika Anda menempel link folder yang sudah ada, `joraaa-notes` meminta scope `drive` agar dapat menulis ke folder tersebut.

## Keamanan Konflik (Zero Silent Overwrite)
Jika catatan yang sama diubah di dua perangkat berbeda sebelum tersinkron, versi lokal Anda tetap aman dan versi dari Drive disimpan sebagai `nama-catatan.conflict-YYYYMMDD-HHmmss.md` dengan notifikasi LED Braun Orange di LCD.
