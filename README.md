# Bang Story CLI 🎬

> Ubah ide cerita menjadi video YouTube dengan AI langsung dari terminal.

Versi Command Line Interface (CLI) independen dari **[Bang Story](https://github.com/bangtutorial/bang-story)** buatan **[Bang Tutorial](https://youtube.com/bangtutorial)**. Tanpa ketergantungan Electron atau Chromium GUI—ringan, skrip-ramah (mendukung output `--json`), dan siap dijalankan di Linux/WSL, macOS, Windows, maupun VPS/container.

---

## 🌟 Fitur Utama

- **Terminal Wizard Interaktif (`bang-story create`):** Panduan langkah demi langkah untuk ide, bahasa, durasi, aspek rasio, gaya visual, narator + pemilihan suara, caption, musik latar, resolusi, hingga nama file output.
- **Mode Otomatisasi (`bang-story generate` / `run`):** Buat video dalam satu perintah terminal lengkap dengan kontrol LLM, model Higgsfield, gaya/font caption, musik latar, watermark, `--stop-after`, dan `--json`.
- **Resumable & Re-Export (`projects resume` / `projects export`):** Lanjutkan proyek yang terputus tanpa mengulang aset yang sudah jadi, atau ekspor ulang dengan resolusi, gaya caption, musik, atau watermark berbeda.
- **Arsitektur BYOK (Bring Your Own Key):** Kunci API dibaca dari `.env` / environment variable atau disimpan di SQLite lokal (`~/.bang-story/studio.db` dengan izin `0600` di Linux/macOS).
- **Konsistensi Visual & Suara:**
  - LLM (Gemini, OpenRouter, Groq, atau endpoint OpenAI-compatible seperti Ollama) menulis naskah, merancang *Character Sheet*, dan menyusun prompt musik.
  - Narasi TTS direkam dalam satu tarikan napas (*continuous take*) lalu dipotong otomatis di jeda hening.
- **Caption Beranimasi Presisi (Whisper DTW):** Mendukung `whisper-cli` lokal untuk menyelaraskan kata per kata dengan Dynamic Time Warping.
- **Ekspor MP4 Berkualitas Tinggi:** Render FFmpeg (`ffmpeg-static` atau system `ffmpeg` via fallback/env `FFMPEG_PATH`) dengan filter gerak kamera `perspective`, transisi `xfade`, audio ducking, normalisasi EBU R128, dan subtitle ASS + SRT.

---

## 📦 Instalasi

### Prasyarat
- **Node.js 20** atau lebih baru.
- **FFmpeg** (sudah dibundel lewat `ffmpeg-static`, atau gunakan FFmpeg sistem / `FFMPEG_PATH`).
- **Whisper CLI** (opsional, untuk caption akurat kata per kata: di macOS `brew install whisper-cpp`, di Linux pasang `whisper-cli` atau setel `WHISPER_PATH`, di Windows sudah tersedia di `resources/whisper/`).

### Pasang dari Repositori

```bash
git clone https://github.com/ridloabelian/bang-story-cli.git
cd bang-story-cli
npm install
npm run build
npm link    # Opsional: mendaftarkan perintah 'bang-story' secara global
```

---

## 🔑 Konfigurasi Kunci API & Pengaturan

Kamu bisa mengisi kunci API lewat file `.env` di direktori kerja atau menyimpannya ke database lokal aplikasi.

### Cara 1: File `.env` (Direkomendasikan)
Salin `.env.example` menjadi `.env`:
```bash
cp .env.example .env
```
Lalu isi kunci yang dibutuhkan (minimal `HIGGSFIELD_API_KEY` + kunci penyedia LLM/TTS seperti `GEMINI_API_KEY`):
```env
HIGGSFIELD_API_KEY=your_key_here
GEMINI_API_KEY=your_gemini_key_here

# Opsional
ELEVENLABS_API_KEY=your_elevenlabs_key_here
OPENROUTER_API_KEY=your_openrouter_key_here
GROQ_API_KEY=your_groq_key_here
CUSTOM_API_KEY=your_custom_key_here
```

### Cara 2: Perintah CLI `config`
```bash
bang-story config set-key higgsfield <kunci-api-higgsfield>
bang-story config set-key gemini     # prompt rahasia tanpa terlihat di history shell
bang-story config test                # uji koneksi semua kunci yang terpasang
bang-story config list                # lihat status kunci & pengaturan aktif

# Contoh mengganti LLM ke OpenRouter / Groq / Ollama
bang-story config set llmProvider groq
bang-story config set llmModel llama-3.3-70b-versatile
```

---

## 🚀 Cara Penggunaan

### 1. Mode Wizard Interaktif
```bash
bang-story create
```

### 2. Mode Otomatisasi (One-Shot Command)
```bash
# Membuat video cerita 60 detik bergaya stickman
bang-story generate \
  --idea "Kisah heroik perjuangan Pangeran Diponegoro dalam Perang Jawa" \
  --duration 60 \
  --style stickman \
  --aspect 16:9 \
  --output output/diponegoro.mp4

# YouTube Shorts 9:16 dengan musik latar, watermark, font Anton, dan output JSON
bang-story generate \
  --idea "3 Fakta unik tentang lubang hitam di luar angkasa" \
  --duration 30 \
  --style flat \
  --aspect 9:16 \
  --caption-style tebal \
  --caption-font anton \
  --music ./backsound.mp3 \
  --watermark ./logo.png \
  --output shorts-blackhole.mp4 \
  --json
```

### 3. Melanjutkan & Mengekspor Ulang Proyek
```bash
# Berhenti di naskah dulu untuk diperiksa, lalu lanjutkan sampai selesai
bang-story generate --idea "Misteri kapal Mary Celeste" --stop-after script --json
bang-story projects show <id>
bang-story projects resume <id>

# Ekspor ulang proyek tanpa caption dengan resolusi 720p
bang-story projects export <id> --res 720 --no-captions --no-srt --output preview.mp4
```

---

## 🛠️ Daftar Perintah

| Perintah | Deskripsi |
|---|---|
| `bang-story create` | Jalankan wizard interaktif lengkap dari awal sampai ekspor. |
| `bang-story generate` (alias: `run`) | Generate video non-interaktif dengan flag lengkap (`--voice`, `--llm`, `--llm-model`, `--image-model`, `--video-model`, `--video`, `--caption-*`, `--no-captions`, `--no-whisper`, `--no-srt`, `--music`, `--watermark`, `--stop-after`, `--json`, dll). |
| `bang-story config list [--json]` | Tampilkan status kunci API (sumber `env`/`db`) dan pengaturan aktif. |
| `bang-story config set-key <provider> [key] [--test]` | Simpan kunci API ke database lokal (prompt interaktif/stdin jika `[key]` dikosongkan). |
| `bang-story config clear-key <provider>` | Hapus kunci API dari database lokal. |
| `bang-story config test [provider] [--json]` | Uji konektivitas kunci API terhadap layanan penyedia. |
| `bang-story config get [key] [--json]` | Lihat semua atau satu kunci pengaturan (`llmProvider`, `llmModel`, `imageModel`, dll). |
| `bang-story config set <key> <value>` | Ubah pengaturan aplikasi (`llmProvider`, `llmModel`, `llmModels.<p>`, `customBaseUrl`, `imageModel`, `videoModel`, `defaultLanguage`, `defaultTtsProvider`, `exportFolder`, `whisperAuto`). |
| `bang-story whisper status [--json]` | Cek kesiapan biner `whisper-cli` dan file model lokal. |
| `bang-story whisper download` / `remove` | Unduh (~488 MB) atau hapus model Whisper Small. |
| `bang-story styles [--category 2d\|3d\|realistis] [--json]` | Tampilkan daftar 16 gaya visual yang didukung. |
| `bang-story captions [--json]` | Tampilkan gaya, posisi, dan 15 font caption yang tersedia. |
| `bang-story models [--all] [--kind ...] [--live <source>] [--json]` | Tampilkan katalog model LLM, Higgsfield gambar/video, dan suara (atau ambil live dari API). |
| `bang-story voices [gemini\|elevenlabs] [--live] [--json]` | Tampilkan daftar suara narator yang tersedia. |
| `bang-story estimate --kind <image\|video> [options]` | Cek perkiraan kredit Higgsfield sebelum generate. |
| `bang-story projects list [--json]` | Daftar proyek yang tersimpan beserta jumlah klip dan durasi. |
| `bang-story projects show <id> [--json]` | Rincian naskah, karakter, dan status aset tiap adegan. |
| `bang-story projects resume <id> [options]` | Lanjutkan proyek yang terhenti tanpa mengulang aset yang sudah selesai. |
| `bang-story projects export <id> [options]` | Ekspor ulang proyek dengan resolusi/caption/musik/watermark baru. |
| `bang-story projects music-prompt <id> [--json]` | Buat prompt musik latar (Suno/Udio) sesuai isi cerita. |
| `bang-story projects duplicate <id> [--json]` | Gandakan proyek beserta seluruh asetnya. |
| `bang-story projects delete <id> [-f, --force]` | Hapus proyek beserta aset medianya dari disk. |

---

## ⚙️ Variabel Lingkungan Tambahan

- `BANG_STORY_DATA_DIR`: Direktori khusus untuk `studio.db`, proyek, dan model Whisper (bawaan: `~/.bang-story` atau `%APPDATA%\Bang Story`).
- `BANG_STORY_FONTS_DIR`: Direktori khusus berisi file font `.ttf` caption.
- `FFMPEG_PATH`: Path eksplisit ke biner `ffmpeg` jika ingin menimpa `ffmpeg-static` / system `PATH`.
- `WHISPER_PATH`: Path eksplisit ke biner `whisper-cli`.

---

## 🧪 Pengembangan & Pengujian

```bash
npm run typecheck   # Cek TypeScript strict
npm run build       # Build dist/cli.js
npm test            # Jalankan unit test & integrasi ekspor FFmpeg offline (tanpa kredit API)
```

---

## 🎨 16 Gaya Visual Siap Pakai

Gunakan `bang-story styles` untuk melihat semua gaya:
- **2D:** `stickman` (Sejarah), `flat` (Edukasi & Sains), `whiteboard` (Tutorial), `collage` (Jurnalisme), `watercolor` (Buku anak), `anime` (Drama/Fiksi), `noir` (Horor/Kriminal), `pixel` (Gaming).
- **3D:** `animation3d` (Animasi keluarga), `clay` (Claymation), `lowpoly` (Sains & teknologi), `diorama` (Miniatur kota).
- **Realistis:** `cinematic` (Misteri sinematik), `documentary` (Foto dokumenter), `archival` (Arsip sejarah), `epic` (Fantasi mitologi).

---

## 📜 Lisensi & Atribusi

Proyek ini berlisensi **[MIT License](LICENSE)**.

- **Karya Asli:** [Bang Story](https://github.com/bangtutorial/bang-story) oleh **Bang Tutorial**.
- **Porting & Arsitektur CLI:** Dikembangkan oleh **[Ridlo Abelian](https://github.com/ridloabelian)**.
