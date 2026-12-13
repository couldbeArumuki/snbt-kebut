# SNBT Kebut

Pendamping belajar pribadi berbasis Progressive Web App (PWA) yang berjalan offline-first untuk persiapan UTBK-SNBT 2027. Semua progres disimpan lokal di browser (IndexedDB + localStorage) tanpa backend, login, atau server berbayar.

## Fitur Utama
- **Latihan Fokus & Review Kesalahan**: Mendukung `pilihan_ganda`, `pilihan_majemuk_kompleks`, dan `isian_singkat`. Opsi selalu ditampilkan dalam teks penuh dan diacak setiap sesi.
- **Tryout Simulasi**: Seluruh subtest berurutan dengan timer terpisah per subtest sesuai `assets/subtests.json`. Pembahasan terbuka setelah Tryout selesai beserta rincian skor per subtest.
- **Materi YouTube**: Jalur materi per subtest dengan embed resmi YouTube, tombol cadangan "Buka di YouTube", status belajar (`Belum`, `Sedang`, `Selesai`), catatan pribadi, dan tombol "Latihan Topik Ini".
- **Bedah Sesi**:
  - **Layer A (Offline)**: Analisis soal lambat (>2x rata-rata sesi), akurasi per topik, topik terlemah, dan pembahasan soal salah.
  - **Layer B (Opsional, Online)**: Analisis mentor AI lewat Gemini API menggunakan API key milikmu sendiri di Pengaturan, lalu disimpan lokal agar bisa dibaca ulang saat offline.
- **Motivasi & Statistik**: Streak harian dengan Streak Freeze tiap 7 hari, heatmap aktivitas 16 minggu, perbandingan Hari ini vs Kemarin, cincin target harian, XP & level, 6 lencana, grafik tren skor, waktu belajar mingguan, serta pengingat harian.
- **Impor & Ekspor**: Tambah bank soal atau materi via JSON dengan validasi skema, serta cadangkan/pulihkan progres lewat file JSON.

## Menjalankan Secara Lokal
Aplikasi ini menggunakan ES Modules murni tanpa build step. Cukup jalankan server statis di folder root proyek:

```bash
python -m http.server 8123
# atau:
npx serve .
```

Lalu buka `http://localhost:8123` di browser (disarankan tampilan mobile atau langsung install sebagai PWA).

## Struktur & Skema JSON

### 1. `assets/subtests.json`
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

Jika kamu menambah subtest baru di `subtests.json`, tambahkan juga file `assets/questions/<id_subtest>.json`.

### 2. `assets/questions/<subtest>.json` (atau lewat Impor Soal)
Setiap file berisi array objek soal dengan skema berikut:

```json
[
  {
    "id": "pm-006",
    "subtest": "penalaran_matematika",
    "topik": "Statistika",
    "tipe": "pilihan_ganda",
    "teks_stimulus": "Teks bacaan atau data opsional.",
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

Catatan penting:
- `tipe` harus salah satu dari `pilihan_ganda`, `pilihan_majemuk_kompleks`, atau `isian_singkat`.
- Untuk `pilihan_majemuk_kompleks`, `jawaban_benar` harus berupa array string: `["Opsi benar 1", "Opsi benar 2"]`.
- Untuk `isian_singkat`, isi `opsi` dengan `[]` dan `jawaban_benar` dengan string jawaban.
- Jangan pakai label huruf (`A.`, `B.`, dst.) di dalam `opsi` atau `jawaban_benar` karena aplikasi mengacak urutan opsi secara otomatis.
- Soal tambahan bisa dimasukkan langsung via tombol **Impor Soal (.json)** di menu **Pengaturan** tanpa menyentuh kode (soal digabung berdasar `id` tanpa duplikat).

### 3. `assets/materi.json` (atau lewat Impor Materi)
Berisi daftar topik video belajar dan tautan ke ID soal:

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

Cara menambah video:
- Isi `youtube_video_id` dengan 11 karakter ID video YouTube (misal dari `https://www.youtube.com/watch?v=VIDEO_ID`), atau langsung tempel link YouTube di bagian **Atur / Ubah YouTube Video ID** pada halaman detail materi di dalam aplikasi.

## DEPLOY (GitHub Pages)
Semua aset menggunakan path relatif (`./`), sehingga siap di-host gratis di GitHub Pages termasuk pada subpath `https://<username>.github.io/<nama-repo>/`.

1. Buat repository baru di GitHub (misal `snbt-kebut`), pastikan `.gitignore` ikut ter-commit agar tidak ada file rahasia yang terunggah.
2. Push seluruh isi folder ini ke branch `main`:
   ```bash
   git init
   git add .
   git commit -m "Deploy SNBT Kebut PWA"
   git branch -M main
   git remote add origin https://github.com/<username>/snbt-kebut.git
   git push -u origin main
   ```
3. Di GitHub repository, buka **Settings -> Pages**.
4. Pada bagian **Build and deployment**, pilih **Deploy from a branch**, branch `main`, folder `/ (root)`, lalu klik **Save**.
5. Tunggu 1-2 menit, lalu buka URL `https://<username>.github.io/snbt-kebut/`. GitHub Pages menyediakan HTTPS otomatis sehingga Service Worker offline dan fitur "Install App / Add to Home Screen" di HP langsung aktif.

Catatan: Jika kamu menambah atau mengubah file setelah deploy, naikkan versi `CACHE_NAME` di `sw.js` (saat ini `v6`) agar browser mengambil pembaruan aset. Setelah deploy, muat ulang aplikasi agar Service Worker baru aktif.
