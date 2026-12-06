# Dokumentasi pengembang Bang Story CLI

Dokumentasi ini untuk siapa pun yang ingin mengembangkan Bang Story CLI, baik sendiri maupun dibantu AI agent.
Untuk cara *memakai* CLI, lihat [README di root](../README.md).

Mulai dari [AGENTS.md](../AGENTS.md): ringkasan proyek, perintah, peta kode, dan aturan yang tidak boleh dilanggar.

| Dokumen | Isi |
|---|---|
| [arsitektur.md](arsitektur.md) | Arsitektur Node.js CLI, pipeline, antrean job, penyimpanan SQLite/aset, dan keamanan |
| [data-model.md](data-model.md) | Skema SQLite, migrasi, arti setiap kolom klip dan pengaturan editor, cara menambah kolom |
| [alur-produksi.md](alur-produksi.md) | Ide → naskah → visual → gambar/video → narasi → caption, termasuk prompt AI |
| [editor-dan-ekspor.md](editor-dan-ekspor.md) | Model timeline, transisi, gerak kamera, caption ASS, dan susunan render FFmpeg |
| [layanan-ai.md](layanan-ai.md) | LLM, TTS, Higgsfield, Whisper, kunci API, cara menambah penyedia/model |
| [pengembangan.md](pengembangan.md) | Setup, perintah, pengujian Vitest + ekspor offline, debugging, rilis npm |
| [konvensi.md](konvensi.md) | Gaya kode dan konvensi proyek |
| [keputusan-teknis.md](keputusan-teknis.md) | Kenapa sesuatu dibuat begitu (dan bug apa yang muncul kalau diubah) |
| [masalah-diketahui.md](masalah-diketahui.md) | Masalah yang belum selesai, batasan, dan ide pengembangan CLI |

Riwayat versi ada di [CHANGELOG.md](../CHANGELOG.md).

## Cara memakai dokumen ini dengan AI agent

- Banyak agent otomatis membaca `AGENTS.md` (Claude Code membacanya lewat `CLAUDE.md`).
- Saat meminta perubahan besar, sebutkan dokumen yang relevan, misalnya:
  "Baca docs/editor-dan-ekspor.md dan docs/keputusan-teknis.md, lalu tambahkan transisi baru *wipe*."
- Minta agent menjalankan `npm run typecheck`, `npm run build`, dan `npm test` di akhir.
- Kalau ada keputusan teknis baru (misalnya mengganti cara render), minta agent mencatatnya di
  `keputusan-teknis.md`, supaya pengembang berikutnya tidak mengulang masalah yang sama.
