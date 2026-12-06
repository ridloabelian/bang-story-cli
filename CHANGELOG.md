# Changelog

Semua perubahan penting dicatat di sini. Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/),
dan nomor versi mengikuti [Semantic Versioning](https://semver.org/lang/id/): **mayor** untuk perubahan yang merusak
data atau alur lama, **minor** untuk fitur baru, **patch** untuk perbaikan.

Cara menaikkan versi ada di [docs/pengembangan.md](docs/pengembangan.md#versi-dan-rilis).

## [Belum dirilis]

### Ditambahkan
- Perintah CLI baru dan lanjutan: `config test`, `config get`, `config set`, `captions`, `voices`, `estimate`,
  `projects resume`, `projects export`, `projects music-prompt`, `projects duplicate`, dan `projects delete`.
- Opsi `generate` / `run` dan `projects resume`: `--voice`, `--llm`, `--llm-model`, `--image-model`,
  `--video-model`, `--video-res`, `--fps`, `--caption-style`, `--caption-pos`, `--caption-size`,
  `--caption-font`, `--no-whisper`, `--no-srt`, `--music`, `--music-volume`, `--no-duck`, `--no-normalize`,
  `--watermark`, `--stop-after`, dan mode `--json`.
- Dukungan impor musik latar lokal dan gambar watermark/overlay (`src/main/assets.ts`).
- Penanganan sinyal `SIGINT`/`SIGTERM` untuk membatalkan job aktif dengan rapi dan menutup SQLite.
- Paket uji otomatis dengan Vitest (`tests/shared.test.ts`, `tests/main-core.test.ts`, dan uji ekspor FFmpeg
  offline di `tests/export-offline.test.ts`).

### Diperbaiki
- `fontsDir()` dan `packageRoot()` tidak lagi membuat folder kosong `resources/fonts` di direktori kerja saat
  CLI dipanggil dari luar repo.
- `resolveFfmpegPath()` menambah fallback `FFMPEG_PATH` → `ffmpeg-static` → `ffmpeg` di sistem `PATH`.
- Flag `--no-captions` kini berfungsi sesuai semantik Commander dan mematikan burn caption serta sinkronisasi Whisper.
- `pipeline.ts` meneruskan `--voice`, model gambar/video, menjaga subdirektori pada `--output`, dan menghindari
  eksekusi Whisper ganda setelah `generateNarration`.
- `whisper.ts` memisahkan pengecekan biner (`whisperBinaryReady()`) dengan status file model agar unduhan model
  488 MB tidak diulang ketika biner belum terpasang.
- Pengamanan database SQLite lokal (`chmod 0600` di POSIX) serta validasi ketat opsi CLI dan provider kunci API.

### Diubah
- Porting dari aplikasi desktop Electron menjadi CLI Node.js mandiri (`src/cli.ts`, dibundle via `tsup`).

## [1.0.0] - 2026-10-02

Rilis pertama Bang Story (sebelumnya bernama Studio Cerita).

### Alur produksi
- Empat langkah: **Ide cerita → Naskah → Storyboard → Editor**, tersimpan otomatis di database lokal.
- Penyusun cerita memakai Gemini, OpenRouter, Groq, atau endpoint custom yang kompatibel dengan OpenAI. Daftar
  modelnya diambil langsung dari penyedia.
- Naskah bisa diubah, ditambah, dihapus, dan diurutkan ulang. Narasi boleh memuat tag ekspresi suara.
- Rencana visual dibuat dari naskah final: prompt gambar berlabel (dunia dan era, aksi, baju per adegan, hal yang
  harus dihindari), pemeran beserta lembar karakter, gerak kamera, transisi, dan arahan gerak video.
- 14 model gambar dan 34 model video Higgsfield, dengan perkiraan kredit dari endpoint `estimate`. Resolusi video
  bisa dipilih per proyek.
- Narasi dibuat dalam satu rekaman utuh (Gemini TTS atau ElevenLabs), lalu dipotong otomatis per adegan.
- Caption akurat dengan Whisper lokal (mode DTW). Klip lama bisa disinkronkan ulang dari tab Caption.
- Panel Musik bisa membuat prompt musik latar untuk Suno atau AI musik lain.

### Editor
- Pratinjau langsung dengan gerak kamera, transisi, caption karaoke, musik latar, dan overlay (logo, watermark,
  teks) yang bisa digeser di pratinjau.
- Timeline seperti editor video:
  - tarik tepi klip untuk mengatur panjangnya (video tidak bisa melebihi panjang aslinya);
  - geser dan potong suara, caption, musik, dan overlay;
  - **Potong** (S atau Ctrl+B) dan **Hapus** (Delete);
  - snap ke playhead dan sambungan;
  - overlay bertumpuk di baris masing-masing.
- Transisi diatur per sambungan dari tombol di antara klip. Panelnya punya pratinjau yang diputar berulang, durasi
  0,2–2 detik, dan tombol terapkan ke semua.
- Gerak kamera bisa diatur untuk klip gambar maupun video. Pratinjaunya diputar tanpa menggeser playhead.
- Caption:
  - 4 gaya dan pilihan tanpa caption;
  - 15 font (4 tegas, 9 kartun/komik, 2 tulisan tangan/elegan) dengan contoh di daftar;
  - ukuran, posisi, warna, dan kotak latar rounded;
  - teksnya bisa diedit langsung dan tersimpan otomatis.
- Suara: volume per klip dan volume narasi. Musik: volume, otomatis mengecil saat narasi, dipotong, dan digeser.

### Ekspor
- MP4 dirender dengan FFmpeg di komputer pengguna. Hasilnya sama dengan pratinjau karena aturan gerak, transisi,
  caption, dan potongan suara dipakai bersama (`src/shared/`).
- Gerak kamera halus memakai filter `perspective`. Caption memakai libass dengan kotak rounded, dan ukurannya
  sama dengan pratinjau.
- Proyek bisa diekspor berulang kali setelah diedit.

### Lainnya
- Kunci API milik pengguna (BYOK), disimpan terenkripsi dengan DPAPI Windows (`safeStorage`).
- Halaman About menampilkan versi aplikasi, tautan ke channel Bang Tutorial, dan video tutorial.
- Salinan siap jalan dengan skrip START untuk Windows dan macOS.
- Dokumentasi pengembang: [AGENTS.md](AGENTS.md) dan folder [docs/](docs/README.md).
- Kode dirilis dengan [lisensi MIT](LICENSE). README dilengkapi badge dan screenshot.
- Installer Windows (`BangStory-Setup-1.0.0.exe`) dengan ikon dari logo Bang Story.
