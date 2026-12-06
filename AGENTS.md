# AGENTS.md — panduan untuk AI agent dan pengembang

Bang Story CLI adalah aplikasi baris perintah (Node.js + TypeScript) yang mengubah ide cerita menjadi video YouTube:
AI menulis naskah dan rencana visual, Higgsfield membuat gambar dan video, Gemini atau ElevenLabs membuat suara
narator, lalu semuanya dirangkai lewat FFmpeg (gerak kamera, transisi, musik, overlay, caption ASS) menjadi MP4 dan SRT.

Baca file ini dulu sebelum mengubah kode. Detail teknis ada di folder [`docs/`](docs/README.md).

## Perintah

```bash
npm install            # pasang dependensi (better-sqlite3 dikompilasi untuk Node lokal)
npm run dev            # jalankan CLI dari sumber TypeScript (tsx src/cli.ts)
npm run typecheck      # wajib bersih: tsc --noEmit (strict + noUnusedLocals/noUnusedParameters)
npm run build          # bundle CLI ke dist/cli.js via tsup (target node20, ESM)
npm test               # jalankan seluruh unit test & integrasi ekspor FFmpeg offline (Vitest)
npm run test:watch     # jalankan Vitest dalam mode watch
```

## Peta kode

```
src/
  cli.ts               entry point CLI (commander, @clack/prompts, ora, signal SIGINT/SIGTERM, closeDb)
  cli/
    validate.ts        validasi flag/argumen CLI dengan pesan error berbahasa Indonesia
    format.ts          spinner progres terminal & formatter --json bersih ke stdout
  main/                inti pipeline, database, AI, FFmpeg, file
    pipeline.ts        orkestrasi resumable (runStoryPipeline, exportProject, resolveOutputTarget)
    assets.ts          impor audio musik lokal & gambar overlay/watermark ke folder proyek
    paths.ts           packageRoot(), dataDir(), fontsDir() (anti-polusi cwd), resolveFfmpegPath()
    repo.ts            akses SQLite (proyek, klip, pemeran, aset, job)
    db/index.ts        skema + migrasi (PRAGMA user_version) + izin file 0600 di POSIX
    story.ts           naskah, rencana visual, prompt musik (LLM dengan dukungan override per panggilan)
    generation.ts      gambar/video Higgsfield, lembar karakter, TTS per klip, estimasi kredit
    narration.ts       narasi satu rekaman utuh lalu dipotong per adegan; sinkron caption
    whisper.ts         whisper.cpp lokal (unduh model, deteksi biner lintas OS, kenali kata)
    align.ts, cuts.ts  cocokkan kata naskah ke hasil Whisper; pilih titik potong antar-adegan
    editing.ts         potong (split) klip, lepas suara klip
    exporter.ts        render MP4 + ASS + SRT dengan FFmpeg
    fontMetrics.ts     lebar teks dari file TTF (untuk kotak caption di ekspor)
    jobs.ts, events.ts antrean job + event bus + AbortSignal
    secrets.ts         kunci API (.env / env var prioritas utama + SQLite lokal)
    settings.ts        pengaturan aplikasi dan cache daftar model/suara
    services/          klien API: gemini, elevenlabs, higgsfield, llm (OpenAI-compatible), audio, http, json
  shared/              logika murni bersama (tipe, aturan gerak, caption, timeline, overlay, gaya, model)
resources/             font caption TTF, whisper-cli.exe + DLL (Windows), file lisensi
tests/                 unit test Vitest & uji integrasi ekspor FFmpeg offline (tanpa API/kredit)
docs/                  dokumentasi pengembang
```

## Aturan yang tidak boleh dilanggar

1. **Resolusi path dan aset eksternal.** Gunakan `packageRoot()`, `fontsDir()`, dan `resolveFfmpegPath()` di
   `src/main/paths.ts`. Jangan pernah membuat folder di `process.cwd()` saat mencari font atau biner, dan selalu
   pakai fallback FFmpeg (`FFMPEG_PATH` → `ffmpeg-static` → `ffmpeg` di `PATH`).
2. **Kunci API milik pengguna (BYOK).** Kunci dibaca dari environment variable / `.env` terlebih dahulu, lalu
   database SQLite lokal (`secrets.ts`, file `studio.db` berizin `0600` di POSIX). Jangan pernah mencetak kunci
   mentah ke stdout, stderr, log, atau pesan error.
3. **Migrasi database hanya ditambah di akhir** array `MIGRATIONS` di `src/main/db/index.ts`. Jangan mengubah
   migrasi lama; `PRAGMA user_version` menghitung berapa yang sudah dijalankan.
4. **Kolom klip baru** harus ditambahkan di semua tempat: tipe `Clip` (`shared/types.ts`), migrasi, `toClip`,
   upsert di `saveSnapshot`, `duplicateProject`, `insertClipAfter`, `CLIP_COLS` (kalau di-patch dari main).
   Detail: [docs/data-model.md](docs/data-model.md).
5. **Teks antarmuka CLI berbahasa Indonesia** (santai, pakai "kamu"); **komentar dan nama simbol kode berbahasa Inggris**.
   Komentar menjelaskan *kenapa*, bukan *apa*.
6. **TypeScript strict** dengan `noUnusedLocals` dan `noUnusedParameters`: hapus impor dan variabel yang tidak dipakai.
7. **Mode `--json` harus bersih.** Jangan mencetak teks banner atau spinner ke `stdout` saat `--json` aktif;
   `stdout` hanya menerima satu objek/array JSON valid.
8. **Jangan mengulang bug yang sudah diperbaiki.** Baca [docs/keputusan-teknis.md](docs/keputusan-teknis.md) sebelum
   mengubah ekspor, narasi, Whisper, atau caption.

## Cara menguji perubahan

- Selalu jalankan: `npm run typecheck && npm run build && npm test`.
- Uji perintah CLI secara manual di direktori terpisah (mis. `/tmp`) dengan `BANG_STORY_DATA_DIR=$(mktemp -d)` agar
  database dan kunci pengguna asli tidak tersentuh.
- Perubahan pada pipeline ekspor wajib diuji lewat `tests/export-offline.test.ts` (merender proyek sintetis menjadi
  MP4 + SRT dan memverifikasi resolusi, durasi, serta keluaran CLI `--json`).

## Dokumentasi lanjutan

| Topik | File |
|---|---|
| Arsitektur, antrean job, penyimpanan | [docs/arsitektur.md](docs/arsitektur.md) |
| Skema database dan tipe data | [docs/data-model.md](docs/data-model.md) |
| Alur produksi (naskah → visual → suara → caption) | [docs/alur-produksi.md](docs/alur-produksi.md) |
| Timeline, transisi, gerak kamera, ekspor FFmpeg | [docs/editor-dan-ekspor.md](docs/editor-dan-ekspor.md) |
| Layanan AI dan kunci API | [docs/layanan-ai.md](docs/layanan-ai.md) |
| Setup, pengujian Vitest, build, rilis | [docs/pengembangan.md](docs/pengembangan.md) |
| Gaya kode dan konvensi | [docs/konvensi.md](docs/konvensi.md) |
| Keputusan teknis dan alasannya | [docs/keputusan-teknis.md](docs/keputusan-teknis.md) |
| Masalah yang diketahui dan ide lanjutan | [docs/masalah-diketahui.md](docs/masalah-diketahui.md) |
