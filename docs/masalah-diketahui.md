# Masalah yang diketahui dan ide pengembangan

## Masalah terbuka & batasan

| Masalah | Keterangan | Petunjuk |
|---|---|---|
| Biner Whisper baru dibundel untuk Windows | Repo menyertakan `resources/whisper/whisper-cli.exe` beserta DLL untuk Windows. Di macOS/Linux, pengguna perlu memasang `whisper-cli` sendiri (`brew install whisper-cpp`, build dari sumber, atau setel `WHISPER_PATH`). | Jika `whisper-cli` belum tersedia, narasi otomatis memakai perkiraan waktu kata (`estimateWordTimings`) agar pipeline tetap berjalan. |
| Tidak semua model eksternal diuji langsung | Katalog Higgsfield berisi 48 model dan banyak penyedia LLM (`openrouter`, `groq`, `custom`). Sebagian besar baru diuji lewat pembentuk body permintaan & unit test, belum seluruhnya diuji terhadap API live. | Uji model prioritas dan catat model yang memerlukan penyesuaian parameter. |
| Kunci di SQLite lokal tidak terenkripsi OS-level | Berbeda dengan versi Electron yang memakai Windows DPAPI (`safeStorage`), CLI lintas-platform menyimpan kunci database sebagai UTF-8 di `studio.db` (dengan izin file `0o600` di POSIX). | Untuk server bersama atau CI/CD, selalu utamakan variabel environment / file `.env`. |
| Pengeditan timeline granular via CLI | Logika `editing.ts` (`splitClip`, `detachVoice`) dan pengaturan `voiceInMs`/`voiceOutMs`/`voiceStartMs` tersedia di `repo.ts`, namun belum semuanya terekspos menjadi subperintah CLI terpisah. | Dapat ditambahkan sebagai subperintah `projects split` atau `projects edit` jika diperlukan. |

## Ide pengembangan

- Subperintah CLI untuk mengedit klip individual (`projects edit-clip`, `projects regenerate <id> --clip <n>`).
- Subperintah `projects upload-youtube` (OAuth) dengan judul & deskripsi otomatis dari naskah.
- Dukungan file preset proyek (JSON/YAML) untuk batch rendering banyak video dari satu skrip.
- Opsi TTS lokal (misalnya Piper / Kokoro / edge-tts) untuk mode 100% gratis tanpa kunci API audio.
- Dukungan penuh pembundelan/unduh otomatis biner `whisper-cli` lintas OS (`linux` / `darwin`).
