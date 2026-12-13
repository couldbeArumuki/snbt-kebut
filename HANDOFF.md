# HANDOFF.md - SNBT Kebut

> Rule for any AI continuing this project: FIRST read this entire `HANDOFF.md` fully, summarize your understanding in 3-5 sentences, then continue from "Next Steps". Do not rewrite or restructure existing working code unless `HANDOFF.md` says so or a bug requires it.

## 1. Project Summary
- **App Name**: SNBT Kebut
- **Purpose**: Personal offline-first Progressive Web App (PWA) for a single Indonesian high-school student preparing for UTBK-SNBT 2027. All UI text is in casual-but-clean Bahasa Indonesia.
- **Tech Stack**:
  - Vanilla JavaScript (ES Modules) + HTML5 + CSS3 (no heavy build step, runs directly as static files, deployable on GitHub Pages with relative `./` paths).
  - Storage: IndexedDB (`js/db/idb.js`) for subtests, questions, materi, sessions, attempts, dailyActivity, profile, activeQuiz; `localStorage` (`js/state/settings.js`) for user settings and user-supplied Gemini API key.
  - Offline & Installability: `manifest.json`, icons (`assets/icons/icon-192.png`, `icon-512.png`, `icon.svg`), `sw.js` Service Worker (`snbt-kebut-cache-v6`, cache-first for app shell & JSON content, pass-through for cross-origin YouTube & Gemini requests).
  - Network (optional): YouTube official iframe embed (Materi) and Gemini REST API (AI Coach Layer B).
- **Key Constraints**:
  - Client-side only: NO backend, NO login, NO Firebase, NO leaderboard, NO social features.
  - Works offline EXCEPT embedded YouTube videos and AI Coach Layer B.
  - Zero hardcoded API keys in source code. Gemini API key is entered by user in Settings, stored in `localStorage`, and excluded from progress export backups.
  - Data-driven content: `assets/subtests.json`, `assets/questions/<id>.json`, `assets/materi.json`.
  - Answer choices always displayed and stored as full text (never A/B/C/D/E letter labels), shuffled per session.

## 2. Current Status
- **Current Phase**: All 4 Phases Complete
- **DONE**:
  - **Phase 1 Verified**: IndexedDB + localStorage data layer, `assets/subtests.json` (7 subtests), 7 `assets/questions/*.json` files (35 original sample questions across `pilihan_ganda`, `pilihan_majemuk_kompleks`, `isian_singkat`), `quizEngine.js`, Latihan mode, silent per-question telemetry (`timeSpentMs`, `answerChangedCount`, `isFlagged`, `isCorrect`), reload/process-death recovery via `activeQuiz`, Bedah Sesi Layer A, Review Kesalahan, Statistik, Dark/Light theme toggle.
  - **Phase 2 Verified**: `assets/materi.json` (14 placeholder topics), Materi tab & `#materi/<id>` YouTube iframe embed + `"Buka di YouTube"` fallback + inline Video ID editor + status (`Belum`/`Sedang`/`Selesai`) + persistent notes + `"Latihan Topik Ini"`, and 7-subtest sequential Tryout mode with per-subtest timers from `subtests.json`, hidden pembahasan until end, and per-subtest score breakdown.
  - **Phase 3 Verified**: Daily streak + automatic 7-day Streak Freeze, 16-week tappable activity heatmap, daily goal SVG progress ring, `"Hari Ini vs Kemarin"` card, XP & levels, 6 badges, SVG weekly study & session score trend charts, topic strength/weakness bars, UTBK countdown, contextual microcopy, smart `"Lanjutkan Belajar"` CTA, and optional daily reminder (Notifications API + in-app banner).
  - **Phase 4 Verified**: AI Coach Layer B (`js/services/geminiCoach.js` with `GEMINI_MODEL = 'gemini-3.5-flash-lite'`, cached offline debrief in IndexedDB, Settings API key + show/hide + `"Tes Koneksi"` + Google AI Studio guide), JSON Import/Export (`Impor Soal`, `Impor Materi`, `Ekspor Progress`, `Impor Progress` with schema validation error lists and ID-based merge), PWA icons + `manifest.json` + `sw.js` (`snbt-kebut-cache-v6`), `README.md` with JSON schemas & GitHub Pages `DEPLOY` guide.
- **IN PROGRESS**: None.
- **NOT STARTED**: None.

## 3. Last Action
- Bumped the Service Worker cache from `snbt-kebut-cache-v5` to `snbt-kebut-cache-v6` after the Gemini model update so clients install the updated `geminiCoach.js` instead of reusing v5 cached JavaScript.

## 4. Next Steps
1. Optional user content updates: paste real YouTube Video IDs into `assets/materi.json` (or inside the Materi view), and add full practice question banks via `assets/questions/*.json` or Settings -> `Impor Soal`.
2. Optional live Gemini test: paste your personal Google AI Studio API key in `Pengaturan` and click `Tes Koneksi` (not tested with a live key here because no API key is hardcoded or provided).
3. Optional offline network simulation test: test toggling Airplane Mode / DevTools Offline in Chrome/Edge directly (the automated `webview_browser` test sandbox did not expose `setOffline(true)`, though `sw.js` registration and all 34 `PRECACHE_URLS` returning HTTP 200 were verified).

## 5. Architecture and Decisions
- **Package / Module Structure**:
  - `index.html`, `manifest.json`, `sw.js`, `css/styles.css`
  - `assets/subtests.json`, `assets/materi.json`, `assets/questions/*.json`, `assets/icons/*`
  - `js/app.js` (hash router + initialization + SW registration)
  - `js/db/idb.js`, `js/db/database.js` (IndexedDB `snbt-kebut-db` v1)
  - `js/state/settings.js` (`localStorage` `snbt_kebut_settings_v1`)
  - `js/domain/quizEngine.js`, `js/domain/motivation.js`
  - `js/services/geminiCoach.js` (`GEMINI_MODEL = 'gemini-3.5-flash-lite'`), `js/services/backup.js`, `js/services/reminder.js`, `js/services/haptics.js`
  - `js/ui/*.js` (`components.js`, `homeView.js`, `belajarView.js`, `quizView.js`, `debriefView.js`, `materiPlayerView.js`, `statistikView.js`, `pengaturanView.js`)
- **Relative Paths for GitHub Pages**: All links, imports, manifest paths, and Service Worker precache paths use `./` relative paths so deploying to `https://<user>.github.io/<repo>/` works without rewriting base paths.
- **Cache Busting**: Whenever static files or JSON assets are modified in future updates, increment `CACHE_NAME` in `sw.js` (currently `snbt-kebut-cache-v6`).

## 6. Known Issues
- Automated browser offline simulation (`context.setOffline(true)`) was unavailable in the test sandbox runtime. Historical verification confirmed a Service Worker install at v5 and 34/34 `PRECACHE_URLS` returning HTTP 200; the current cache version is v6.
- Live Gemini API call with a real key was not executed (empty-key validation and graceful fallback UI were verified).

## 7. Do Not Change
- Keep `GEMINI_MODEL` in a single constant in `js/services/geminiCoach.js`.
- Keep all paths relative (`./`) for GitHub Pages compatibility.
- Keep `geminiApiKey` excluded from `buildProgressExportObject()` in `js/services/backup.js`.

## 8. How to Run and Test
- Run a local static HTTP server in the project root:
  `python -m http.server 8123` (or `npx serve .`)
- Open `http://localhost:8123/` in a browser (recommended: mobile viewport 375x812 or Chrome DevTools device toolbar).
- Syntax check all JS files: `Get-ChildItem -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }`.

## 9. Open Questions
- None.

## CHANGELOG
- 2026-12-13: Bumped the Service Worker cache to `snbt-kebut-cache-v6` so deployed clients install the Gemini model update instead of reusing the v5 cached JavaScript.
- 2026-12-13: Initialized `HANDOFF.md`, pivoted from native Android to Vanilla JS PWA.
- 2026-12-13: Completed and verified Phase 1 (IndexedDB data layer, 35 sample questions, Latihan quiz, reload recovery, Bedah Sesi Layer A, Review Kesalahan, Statistik, Dark/Light theme).
- 2026-12-13: Completed and verified Phase 2 (Materi YouTube player + notes + status + linked practice, 7-subtest sequential Tryout mode with per-subtest timers & breakdown).
- 2026-12-13: Completed and verified Phase 3 (streak + automatic 7-day freeze, 16-week tappable heatmap, daily progress ring, Hari ini vs kemarin, XP & badges, SVG charts, UTBK countdown, microcopy, reminders).
- 2026-12-13: Completed and verified Phase 4 (AI Coach Layer B, Settings API key & connection test, Import/Export JSON with validation, PWA icons + `manifest.json` + `sw.js` v5, `README.md`, contrast & unit checks).
