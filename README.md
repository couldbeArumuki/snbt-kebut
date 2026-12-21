<div align="center">

<img src="./assets/icons/brand-logo.jpg" alt="Logo SNBT Kebut" width="112" height="112" />

# 🔥 SNBT Kebut

**Teman belajar UTBK-SNBT offline-first yang cepat, fokus, dan bebas ribet.**  
Buka di HP, install jadi aplikasi (PWA), dan kebut latihan soal kapan pun—bahkan tanpa kuota.

![PWA Offline-First](https://img.shields.io/badge/PWA-Offline--First-111113?style=flat-square&logo=pwa&logoColor=white)
![Bank Soal](https://img.shields.io/badge/Bank%20Soal-1.406%20Soal-F97316?style=flat-square)
![Subtest](https://img.shields.io/badge/Subtest-8%20Subtest-DC2626?style=flat-square)
![Dark Mode](https://img.shields.io/badge/Theme-OLED%20Black%20%26%20Light-000000?style=flat-square)
![Build](https://img.shields.io/badge/Stack-Vanilla%20JS%20%E2%80%A2%20IndexedDB-27272A?style=flat-square)

[**✨ Fitur Utama**](#-fitur-utama) · [**📚 Bank Soal**](#-bank-soal) · [**🎨 Tampilan & Mode**](#-tampilan--mode-performa) · [**⚙️ Setup & Deploy**](#%EF%B8%8F-setup-skema--deploy)

</div>

---

## ✨ Fitur Utama

### 🎯 Latihan Fokus, Belajar Santai & Review Kesalahan
- Mendukung **4 tipe soal UTBK-SNBT**: `pilihan_ganda`, `pilihan_majemuk_kompleks`, tabel `benar_salah` (radio per pernyataan), dan `isian_singkat`.
- Mode **Belajar Santai** tanpa timer dengan pembahasan langsung tiap soal.
- Opsi jawaban selalu tampil utuh dalam teks penuh dan **diacak otomatis** setiap sesi.
- Dukungan **diagram & tabel gambar** berlatar putih agar tetap tajam dibaca di mode gelap.
- Filter cepat berdasarkan subtest, topik, tipe soal, atau khusus **Review Soal Salah / Ditandai**.

### ⏱️ Tryout Simulasi Berwaktu
- Jalankan seluruh subtest secara berurutan dengan timer terpisah per subtest sesuai standar `assets/subtests.json`.
- Pembahasan lengkap dan rincian skor tiap subtest terbuka begitu Tryout selesai.

### 🔍 Bedah Sesi (Evaluasi Pintar)
- **⚡ Layer A (100% Offline):** Deteksi soal lambat (>2× rata-rata sesi), akurasi per topik, highlight topik terlemah, dan ulasan soal yang salah.
- **🤖 Layer B (Opsional, Online):** Analisis mentor AI menggunakan Gemini API dengan API key milikmu sendiri di Pengaturan, lalu hasilnya disimpan lokal agar tetap bisa dibaca saat offline.

### 🔥 Streak, Gamifikasi & Statistik
- **Streak Harian** bernuansa *ember* merah-oranye lengkap dengan **Streak Freeze** otomatis tiap 7 hari.
- Cincin progres target harian, perbandingan **Hari Ini vs Kemarin**, serta **XP & Level**.
- **Heatmap aktivitas 16 minggu**, grafik tren skor, waktu belajar mingguan, dan **lencana bertingkat** (Perunggu, Perak, Emas, Berlian).
- Pengingat belajar harian di dalam aplikasi.

### 🎬 Materi Video YouTube
- Jalur materi per subtest dengan embed resmi YouTube dan tombol cadangan *Buka di YouTube*.
- Lacak status belajar (`Belum`, `Sedang`, `Selesai`), simpan catatan pribadi, dan langsung lompat ke **Latihan Topik Ini**.

### 🌐 Mode Online & Papan Peringkat *(Opsional)*
- Login akun Google (via Firebase) untuk sinkronisasi progres dan melihat **papan peringkat komunitas** serta saling kirim penyemangat.
- Tetap berjalan penuh secara lokal tanpa login kalau kamu mau fokus sendirian.

### 🎨 Tampilan & Mode Performa
- **🖤 Full Black OLED Dark Mode:** Hitam pekat (`#000000`) dengan permukaan abu-abu netral dan aksen monokrom tegas—nyaman di mata, bebas nuansa neon.
- **☀️ Daylight Light Mode:** Bersih, lembut, dan mudah dibaca di luar ruangan.
- **🪶 Mode Ringan (Hemat Baterai):** Menghilangkan efek blur & animasi berat supaya tetap mulus di HP spek ringan, lengkap dengan **pengingat otomatis saat lag terdeteksi**.
- **📱 Proporsional di Mobile:** Skala mobile 70% yang rapi dengan navigasi dock di bawah dan **animasi splash logo** saat aplikasi dibuka.

### 📦 Impor, Ekspor & Offline Penuh
- Semua progres disimpan lokal di browser (**IndexedDB + localStorage**) dan bisa dicadangkan atau dipulihkan kapan saja via file `.json`.
- Tambah bank soal atau materi sendiri lewat menu **Pengaturan** tanpa menyentuh kode.
- Didukung **Service Worker** sehingga aset dan soal yang sudah tersimpan tetap jalan lancar saat offline.

---

## 📚 Bank Soal

Total **1.406 soal tervalidasi + pembahasan** (termasuk **325 soal bergambar**) di **8 subtest**:

| Kode | Subtest | Jumlah Soal | Soal Bergambar |
| :--- | :--- | :---: | :---: |
| `PU` | Penalaran Umum | 83 | — |
| `PPU` | Pengetahuan & Pemahaman Umum | 44 | — |
| `PBM` | Pemahaman Bacaan & Menulis | 44 | — |
| `PK` | Pengetahuan Kuantitatif | 680 | 198 |
| `LIP` | Literasi Ilmu Pengetahuan *(Saintek & Soshum)* | 166 | — |
| `LBI` | Literasi Bahasa Indonesia | 0 | — |
| `LBE` | Literasi Bahasa Inggris | 65 | — |
| `PM` | Penalaran Matematika | 324 | 127 |
| **Total** | **8 Subtest** | **1.406** | **325** |

---

## 🧭 Navigasi Cepat

| Tab | Fungsi |
| :--- | :--- |
| 🏠 **Beranda** | Streak & target harian, langkah berikutnya, dan akses cepat per subtest |
| 📖 **Belajar** | Hub chooser: Latihan Soal, Tryout Simulasi, dan Materi Video |
| 🌐 **Online** | Login Google, papan peringkat, dan pesan semangat *(opsional)* |
| 📊 **Statistik** | Evaluasi performa, heatmap 16 minggu, rincian topik, dan lencana |
| ⚙️ **Pengaturan** | Profil, target harian, tema (Terang/Gelap/Ringan), suara, impor & cadangan JSON |

---

## ⚙️ Setup, Skema & Deploy

### 1. Menjalankan Secara Lokal

Proyek ini memakai **ES Modules murni** tanpa build step berat.

**Opsi A — Server Statis (Paling Cepat)**
```bash
python -m http.server 8123
# atau:
npx serve .
```
Lalu buka `http://localhost:8123` di browser (disarankan mode mobile atau install sebagai PWA).

**Opsi B — Server Node.js / Express**
```bash
npm install
npm start
```
Server berjalan di `http://localhost:3000` (port bisa diatur lewat `.env` dengan `PORT=3000`).

---

### 2. Struktur & Skema JSON

#### `assets/subtests.json`
Mengatur daftar subtest, jumlah soal default Tryout, dan durasi menit per subtest:
```json
[
  {
    "id": "penalaran_matematika",
    "nama": "Penalaran Matematika",
    "jumlah_soal_default": 20,
    "durasi_menit_default": 42
  }
]
```
> Jika menambah subtest baru, tambahkan juga file `assets/questions/<id_subtest>.json`.

#### `assets/questions/<subtest>.json` *(atau lewat Impor Soal)*
```json
[
  {
    "id": "pm-006",
    "subtest": "penalaran_matematika",
    "topik": "Statistika",
    "tipe": "pilihan_ganda",
    "teks_stimulus": "Teks bacaan atau data opsional.",
    "gambar": "./assets/question-images/contoh.jpg",
    "soal": "Pertanyaan lengkap...",
    "opsi": [
      "Teks pilihan 1",
      "Teks pilihan 2",
      "Teks pilihan 3",
      "Teks pilihan 4",
      "Teks pilihan 5"
    ],
    "jawaban_benar": "Teks pilihan 1",
    "pembahasan": "Penjelasan langkah demi langkah.",
    "tingkat": "sedang"
  }
]
```

**Catatan skema:**
- `tipe`: salah satu dari `pilihan_ganda`, `pilihan_majemuk_kompleks`, `benar_salah`, atau `isian_singkat`.
- `pilihan_majemuk_kompleks`: `jawaban_benar` berupa array string (`["Opsi benar 1", "Opsi benar 2"]`).
- `benar_salah`: `opsi` berupa daftar pernyataan, `jawaban_benar` berupa array boolean/string sesuai urutan pernyataan.
- `isian_singkat`: isi `opsi` dengan `[]` dan `jawaban_benar` dengan string jawaban.
- Hindari label huruf (`A.`, `B.`, dst.) di dalam `opsi` karena urutan opsi diacak otomatis.
- Field `gambar` bersifat opsional (path relatif `./assets/question-images/...`).
- Soal tambahan bisa langsung diimpor lewat tombol **Impor Soal (.json)** di menu **Pengaturan** (otomatis digabung berdasarkan `id`).

#### `assets/materi.json` *(atau lewat Impor Materi)*
```json
[
  {
    "id": "mat-pm-01",
    "subtest": "penalaran_matematika",
    "judul": "Statistika dan Peluang",
    "youtube_video_id": "dQw4w9WgXcQ",
    "catatan": "Ringkasan awal opsional",
    "status": "belum",
    "linked_question_ids": ["pm-001", "pm-002"]
  }
]
```
> Isi `youtube_video_id` dengan 11 karakter ID video YouTube, atau tempel langsung URL YouTube dari halaman detail materi di dalam aplikasi.

---

### 3. Deploy ke GitHub Pages

Semua aset menggunakan path relatif (`./`), jadi langsung siap di-host gratis di GitHub Pages (termasuk di subpath `https://<username>.github.io/<nama-repo>/`).

1. Buat repository di GitHub dan pastikan `.gitignore` ikut ter-commit agar file rahasia tidak terunggah.
2. Push proyek ke branch `main`:
   ```bash
   git init
   git add .
   git commit -m "Deploy SNBT Kebut PWA"
   git branch -M main
   git remote add origin https://github.com/<username>/snbt-kebut.git
   git push -u origin main
   ```
3. Buka **Settings → Pages** di repository GitHub kamu.
4. Pada **Build and deployment**, pilih **Deploy from a branch** → branch `main` → folder `/ (root)` → klik **Save**.
5. Tunggu 1–2 menit, lalu buka URL GitHub Pages milikmu. HTTPS aktif otomatis sehingga Service Worker offline dan tombol *Install / Add to Home Screen* di HP langsung bisa dipakai.

### 4. Konfigurasi Firebase Login *(Opsional)*
Jika menggunakan fitur login Google & papan peringkat di domain baru, tambahkan domain deploy kamu (misal `<username>.github.io`) ke daftar **Authorized domains** pada Firebase Console → **Authentication → Settings**.

### 5. Pembaruan Cache PWA
Setiap kali menambah atau mengubah aset setelah deploy, naikkan versi `CACHE_NAME` di `sw.js` (misalnya dari `snbt-kebut-cache-v42` ke `v43`) agar browser pengguna otomatis memuat versi terbaru.
