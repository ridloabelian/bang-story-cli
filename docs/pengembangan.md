# Pengembangan

## Persiapan

- **Node.js 20+** dan `npm` (termasuk toolchain C++ standar bila `better-sqlite3` perlu kompilasi dari sumber).
- Koneksi internet saat `npm install` (`ffmpeg-static` mengunduh biner FFmpeg sesuai OS). Jika sistem menggunakan
  distro dengan `ffmpeg` terpisah atau biner statis gagal dijalankan, aplikasi otomatis memakai `ffmpeg` di `PATH`
  atau path dari `FFMPEG_PATH`.

```bash
npm install
npm run typecheck
npm run build
npm test
```

## Perintah

| Perintah | Fungsi |
|---|---|
| `npm run dev -- <args>` | jalankan CLI langsung dari sumber TypeScript via `tsx src/cli.ts` |
| `npm run typecheck` | TypeScript strict (`tsconfig.json`, `noUnusedLocals` & `noUnusedParameters`) |
| `npm run build` | bundle CLI ke `dist/cli.js` dengan `tsup` (ESM, target `node20`) |
| `npm test` | jalankan seluruh tes Vitest (`vitest run`) termasuk uji ekspor FFmpeg offline |
| `npm run test:watch` | jalankan Vitest dalam mode watch |

Alias impor: `@shared/*` → `src/shared/*`.

## Variabel lingkungan pengembangan & pengujian

| Variabel | Fungsi |
|---|---|
| `BANG_STORY_DATA_DIR` | folder data alternatif (`studio.db`, `projects/`, `models/`) agar data asli aman |
| `BANG_STORY_FONTS_DIR` | override folder font `.ttf` |
| `FFMPEG_PATH` | override path biner `ffmpeg` |
| `WHISPER_PATH` | override path biner `whisper-cli` |
| `STUDIO_HF_BASE` | base URL server mock Higgsfield untuk uji tanpa kredit |
| `STUDIO_WHISPER_URL` | URL model Whisper alternatif untuk menguji unduhan |

Contoh menguji CLI secara terisolasi tanpa menyentuh `~/.bang-story`:

```bash
TMP_DATA=$(mktemp -d)
BANG_STORY_DATA_DIR="$TMP_DATA" node dist/cli.js config list
rm -rf "$TMP_DATA"
```

## Pengujian otomatis (Vitest)

Suite uji ada di folder `tests/` dan dikonfigurasi lewat `vitest.config.ts`:

- `tests/shared.test.ts`: menguji modul murni `src/shared/` (`captions`, `motion`, `timeline`, `speech`, `overlays`,
  `script`, `higgsfield`).
- `tests/main-core.test.ts`: menguji `align.ts`, `cuts.ts`, `services/json.ts`, `paths.ts` (`packageRoot`, `fontsDir`
  tanpa membuat folder di `cwd`, `resolveFfmpegPath`), `resolveOutputTarget`, serta `repo.ts`/`settings.ts`/`secrets.ts`
  di `BANG_STORY_DATA_DIR` terisolasi.
- `tests/export-offline.test.ts`: uji integrasi nyata tanpa kredit API — membangkitkan PNG dan WAV sintetis dengan
  FFmpeg/Node, mengisi proyek SQLite 2 klip, menjalankan `exportProject()` (720p, gerak kamera, `xfade`, caption ASS
  karaoke, text overlay, musik latar dengan ducking, dan `.srt`), serta mengeksekusi biner hasil build `dist/cli.js`
  dengan `--no-captions --no-srt --output nested/no-cap.mp4 --json` dari direktori kosong.

## Memeriksa hasil ekspor manual

```bash
# durasi video dan audio harus sama dengan total durasi klip
ffmpeg -i hasil.mp4 -map 0:v -c copy -f null -
ffmpeg -i hasil.mp4 -map 0:a -c copy -f null -
# cuplikan frame di detik tertentu
ffmpeg -ss 1.5 -i hasil.mp4 -frames:v 1 frame.png
```

Selama ekspor berlangsung, graph filter FFmpeg ditulis ke `<dataDir>/tmp/export-<jobId>/graph.txt` (dan dihapus saat
ekspor selesai atau dibatalkan).

## Versi dan rilis

1. Naikkan versi di `package.json` (`npm version <versi> --no-git-tag-version`) dan sinkronkan versi di `src/cli.ts`.
2. Catat perubahan di `CHANGELOG.md`.
3. Jalankan `npm run typecheck && npm run build && npm test`.
4. Pastikan `package.json` `"files"` mencakup `dist`, `resources/fonts`, `resources/licenses`, dan `resources/whisper`
   bila ingin mempublikasikan ke npm atau membuat tarball distribusi (`npm pack`).
