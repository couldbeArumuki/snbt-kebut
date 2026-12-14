# HANDOFF.md - SNBT Kebut

> Rule for any AI continuing this project: FIRST read this entire `HANDOFF.md` fully, summarize your understanding in 3-5 sentences, then continue from "Next Steps". Do not rewrite or restructure existing working code unless `HANDOFF.md` says so or a bug requires it.

## 1. Project Summary
- **App Name**: SNBT Kebut
- **Purpose**: Personal offline-first Progressive Web App (PWA) for a single Indonesian high-school student preparing for UTBK-SNBT 2027. All UI text is in casual-but-clean Bahasa Indonesia.
- **Tech Stack**:
  - Vanilla JavaScript (ES Modules) + HTML5 + CSS3 (no heavy build step, deployable on GitHub Pages with relative `./` paths).
  - Storage: IndexedDB (`js/db/idb.js`), `localStorage` (`js/state/settings.js`).
  - Offline & Installability: `manifest.json`, icons, `sw.js` (`snbt-kebut-cache-v7`).
  - Network (optional): YouTube iframe embed (Materi) and Gemini REST API (`GEMINI_MODEL = 'gemini-3.5-flash'` in `js/services/geminiCoach.js`).
- **Key Constraints**:
  - Client-side only: NO backend, NO login, NO Firebase, NO leaderboard, NO social features.
  - Zero hardcoded API keys in source code.
  - Question schema supports optional `"gambar"` field (relative path like `./assets/question-images/...`) rendered in `quizView.js` and `debriefView.js`, and preserved by `backup.js`.

## 2. Current Status
- **Current Phase**: All 4 App Phases Complete + Partial Google Drive Question Bank Import (109 questions total, 9 with diagram images).
- **DONE**:
  - App Phases 1-4 complete and verified.
  - Note: `GEMINI_MODEL` in `js/services/geminiCoach.js` was updated to `'gemini-3.5-flash'` prior to this session and preserved.
  - Added image rendering support (`gambar` field) in `quizEngine.js`, `quizView.js`, `debriefView.js`, `backup.js`, and `css/styles.css`, plus `SEED_BANK_VERSION` auto-merge in `js/db/database.js`.
  - Downloaded ALL 6 PDFs from Google Drive folder `15nNU6r5RYPFQKzC2tt4zZNYtoQXQMEzw` into `C:\Users\Administrator\.gemini\antigravity\brain\2d61e037-4333-4eb5-a1bd-b3bb54a4c9a6\scratch\drive_pdfs\`:
    1. `1_PONENS_TOLLENS_SILOGISME.pdf` (3 pages) -> **DONE**: 8 questions added to `penalaran_umum.json`.
    2. `4_SOAL_ASLI_UTBK_2024_PKPM.pdf` (9 pages) -> **DONE**: 19 complete questions added (12 to `pengetahuan_kuantitatif.json`, 7 to `penalaran_matematika.json`) + 6 cropped diagram JPEGs in `assets/question-images/` cached in `sw.js`.
    3. `5_SOAL_TO_AGUSTUS_TPS.pdf` (21 pages) -> **PARTIAL (47/78 DONE)**: #32-48 added to `pengetahuan_pemahaman_umum.json` (17), #49-63 to `pemahaman_bacaan_menulis.json` (15), #64-78 to `literasi_bahasa_inggris.json` (15). Remaining from #5: #1-16 (PU) & #17-31 (PK, includes 4 diagrams on pages 4 & 6).
- **NOT YET TRANSCRIBED (downloaded locally in `scratch\drive_pdfs\`)**:
  - `5_SOAL_TO_AGUSTUS_TPS.pdf` questions #1-31 (pages 1-7).
  - `2_PU_PM_GO.pdf` (16 pages, image-only scan).
  - `6_SOAL_UTBK_2023.pdf` (38 pages, image-only scan; 38 JPEGs already extracted to `scratch\utbk2023_pages\`).
  - `3_SOAL_ASLI_UTBK_2022_TPS.pdf` (49 pages).

## 3. Last Action
- Added 74 questions from Drive PDFs #1, #4, and #5 (bringing total bank to 109 questions across 7 subtests, with 6 cropped diagram images in `assets/question-images/`), bumped `SEED_BANK_VERSION` to `'2026-12-14-drive-v2'` and `sw.js` to `'snbt-kebut-cache-v7'`, and launched browser verification.

## 4. Next Steps
1. If user wants the remaining Drive PDFs converted:
   - Finish `5_SOAL_TO_AGUSTUS_TPS.pdf` #1-31 (crop diagrams on pages 4 & 6 using PowerShell `System.Drawing`).
   - Transcribe `2_PU_PM_GO.pdf` (16 pages), `6_SOAL_UTBK_2023.pdf` (`scratch\utbk2023_pages\page_01.jpg`..`page_38.jpg`), and `3_SOAL_ASLI_UTBK_2022_TPS.pdf` (49 pages) in batches, cropping any diagrams into `assets/question-images/`, adding to `sw.js` `PRECACHE_URLS`, and bumping `SEED_BANK_VERSION` + `CACHE_NAME`.

## 5. Architecture and Decisions
- `database.js` uses `SEED_BANK_VERSION` in `localStorage` so adding new questions to `assets/questions/*.json` merges automatically into existing users' IndexedDB without wiping progress.
- Question diagrams are cropped to exclude options/highlighted answers and displayed inside a white-padded `.question-image-wrap` so dark-ink scans remain readable in Dark Mode.

## 6. Known Issues
- None.

## 7. Do Not Change
- Keep `GEMINI_MODEL = 'gemini-3.5-flash'` in `js/services/geminiCoach.js`.
- Keep all paths relative (`./`).

## 8. How to Run and Test
- `python -m http.server 8123` in `C:\Users\Administrator\.gemini\antigravity\scratch\snbt-kebut` and open `http://localhost:8123/`.

## 9. Open Questions
- None.

## CHANGELOG
- 2026-12-13: Completed Phases 1-4 of SNBT Kebut PWA.
- 2026-12-14: Downloaded all 6 Drive PDFs; added question image (`gambar`) support to app & SW; imported 74 questions + 6 cropped diagrams from PDFs #1, #4, and #5 (total 109 questions).
- 2026-12-14: Applied iPhone-style glassmorphism UI polish in `css/styles.css` (floating frosted bottom dock, sticky frosted quiz topbar, Apple HIG dark/light palette, `snbt-kebut-cache-v8`), verified at 375x812 with 0 console errors.
- 2026-12-14: Added subtle 190ms `pageEnter` view transition animation on route changes in `css/styles.css` and `js/app.js` (`snbt-kebut-cache-v9`).
