# Arsitektur

## Teknologi

| Bagian | Teknologi |
|---|---|
| Runtime & CLI | Node.js 20+, TypeScript strict, `commander`, `@clack/prompts`, `ora`, `picocolors` |
| Build | `tsup` (ESM single bundle ke `dist/cli.js`), `tsx` untuk mode `npm run dev` |
| Testing | Vitest (`vitest run`) + uji ekspor MP4 offline dengan FFmpeg |
| Database | SQLite lewat `better-sqlite3` |
| Video/audio | FFmpeg (`FFMPEG_PATH` → `ffmpeg-static` → `ffmpeg` sistem), `libass` untuk caption |
| Pengenal suara | `whisper.cpp` (`WHISPER_PATH`, `resources/whisper/whisper-cli.exe` di Windows, atau `PATH`) + model Whisper Small |
| AI | Gemini (`@google/genai`), API OpenAI-compatible (OpenRouter, Groq, custom), ElevenLabs, Higgsfield |

## Alur Eksekusi CLI

```
┌────────────────── src/cli.ts (Commander + Clack + Ora) ──────────────────┐
│ validasi input (src/cli/validate.ts) + formatter output (src/cli/format) │
│ penanganan SIGINT/SIGTERM → AbortController + closeDb()                  │
└───────────────────────────────────┬──────────────────────────────────────┘
                                    ▼
┌──────────────────────── src/main/pipeline.ts ────────────────────────────┐
│ runStoryPipeline() (resumable & --stop-after) / exportProject()          │
├─────────────────┬───────────────────────┬────────────────────────────────┤
│ story.ts (LLM)  │ generation.ts (HF/TTS)│ narration.ts + whisper.ts      │
│                 │                       │ exporter.ts (FFmpeg + libass)  │
└─────────────────┴───────────────────────┴────────────────────────────────┘
                                    ▼
┌─────────────────────────── SQLite + Disk ────────────────────────────────┐
│ repo.ts, settings.ts, secrets.ts, assets.ts, paths.ts, db/index.ts       │
└──────────────────────────────────────────────────────────────────────────┘
```

- **`src/cli.ts`**: mem-parsing argumen via `commander`, memvalidasi input, mengoordinasikan spinner progres atau
  mode `--json` yang menjaga `stdout` tetap bersih, serta menutup koneksi SQLite lewat `closeDb()` di `finally` maupun
  saat menerima `SIGINT`/`SIGTERM`.
- **`src/main/pipeline.ts`**: mengorkestrasi seluruh tahap dari inisialisasi proyek, penulisan naskah, rencana visual,
  *character sheet*, pembuatan gambar/video, narasi *continuous take*, sinkronisasi Whisper DTW (hanya klip yang
  perlu), hingga ekspor MP4/SRT lewat `exportProject()`.
- **`src/main/paths.ts`**: menyelesaikan lokasi akar paket (`packageRoot()`), direktori font (`fontsDir()`, tanpa
  pernah membuat direktori kosong di `process.cwd()`), dan biner FFmpeg (`resolveFfmpegPath()`).

## Antrean job

`src/main/jobs.ts` menjalankan pekerjaan panjang sebagai **job** yang tersimpan di tabel `jobs` dan dilaporkan lewat
`EventEmitter` (`src/main/events.ts`):

| Antrean | Batas paralel | Dipakai untuk |
|---|---|---|
| `higgsfield` | 3 | gambar, lembar karakter, video |
| `tts` | 2 | narasi, TTS per klip |
| `whisper` | 1 | sinkron caption (Whisper memakai banyak core CPU) |
| `export` | 1 | ekspor MP4 |

Setiap job menerima `AbortSignal` sehingga pembatalan lewat `SIGINT` (`Ctrl+C`) menghentikan proses anak FFmpeg/Whisper
atau membatalkan antrean Higgsfield dengan bersih.

## Penyimpanan

Semua data lokal disimpan di `dataDir()` (`src/main/paths.ts`), dengan urutan prioritas:
1. `process.env.BANG_STORY_DATA_DIR` (jika disetel)
2. `%APPDATA%\Bang Story` (Windows)
3. `~/.bang-story` (Linux/macOS)

```
<dataDir>/
  studio.db                 SQLite: proyek, klip, pemeran, aset, job, pengaturan, kunci, cache
  projects/<id-proyek>/
    images/  videos/  audio/  music/  overlays/     file hasil generate dan impor lokal
  models/whisper/ggml-small.bin                     model Whisper (diunduh via whisper download)
  tmp/                                              file sementara render/Whisper (dihapus di finally)
```

- Nama folder proyek dan file berupa ID acak; judul hanya ada di database.
- Path aset disimpan **relatif** terhadap folder proyek (`assets.local_path`), sehingga proyek bisa disalin atau
  digandakan utuh (`duplicateProject`).
- Menghapus proyek (`projects delete`) menghapus foldernya di disk sekaligus baris di database.

## Keamanan

- **Prioritas kunci API (BYOK)**: `secrets.ts` memeriksa environment variable (termasuk `.env` di direktori kerja)
  terlebih dahulu sebelum membaca tabel `secrets` di `studio.db`.
- **Izin file database**: di POSIX (Linux/macOS), `db/index.ts` mengatur permission `studio.db` ke `0o600` agar hanya
  bisa dibaca oleh pemilik akun.
- **Masking**: `keyStatuses()` hanya menampilkan potongan kunci termasking (`preview`), dan `--json` tidak pernah
  membocorkan kunci mentah.
- **Input prompt rahasia**: `bang-story config set-key <provider>` tanpa argumen kunci membaca input lewat prompt
  tersembunyi (`@clack/prompts` password) atau stdin (untuk piping), sehingga kunci tidak tercatat di riwayat shell.
