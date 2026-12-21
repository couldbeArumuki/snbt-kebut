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
- **Current Phase**: All 4 App Phases Complete + KatKielProject'26 Question Bank Imported (**1,406 questions + pembahasan**, including dedicated **Literasi Ilmu Pengetahuan** subtest: 73 LIP Saintek + 93 LIP Soshum = 166).
- **DONE**:
  - App Phases 1-4 complete and verified (including iPhone-style glassmorphism polish and 190ms page transition animation).
  - Note: `GEMINI_MODEL` in `js/services/geminiCoach.js` is `'gemini-3.5-flash'`.
  - **2026-12-21 KatKiel Import + LIP + PK/PM Diagrams**: Added dedicated `literasi_ilmu_pengetahuan` subtest to `assets/subtests.json` (plus 2 topics in `assets/materi.json`). Parsed **1,406 valid questions + pembahasan** (PU 83, PPU 44, PBM 44, PK 680, **LIP 166 [73 Saintek + 93 Soshum]**, LBI 0, LBE 65, PM 324). Extracted **314 cropped diagram/table JPEGs (5.04 MB)** into `assets/question-images/` using PyMuPDF full-width safe band cropping and attached `"gambar"` to **212 PK** + **138 PM** questions (**350 image-enabled questions**). `sw.js` caches images dynamically on fetch (`snbt-kebut-cache-v14`); `SEED_BANK_VERSION = '2026-12-21-katkiel-v3-imgs'`.

## 3. Last Action
- Added custom SNBT Kebut geometric logo, emphasized warm ember streak hero card with subtle flame glow, and switched dark mode to pure OLED black (`sw.js` `v41`).

## 4. Next Steps
1. Per user's plan for next chat/session: separate bottom navigation / dashboard sections cleanly between Belajar (materi + latihan ber-pembahasan langsung), Latihan Soal, and Tryout.
2. Optional: 44 remaining questions in `KatKielProject'26` (PK 23, PM 21 with vector diagrams or non-standard answer formatting like "Tidak ada opsi yang tepat") can be reviewed/added later.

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
- 2026-12-21: Emptied all 7 `assets/questions/*.json` files and `assets/question-images/`, added IndexedDB seed purge on `SEED_BANK_VERSION = '2026-12-21-empty-reset'`, kept Materi tab accessible when bank is empty, and bumped `sw.js` to `snbt-kebut-cache-v11`.
- 2026-12-21: Imported 1,315 questions + pembahasan from `KatKielProject'26` (Drive PDF `1HVrnbA5PVV232LEsRl-aNwDlI081Sq0P`) across all 7 subtests, validated against schema, bumped `SEED_BANK_VERSION = '2026-12-21-katkiel-v1'` and `sw.js` to `snbt-kebut-cache-v12`.
- 2026-12-21: Added dedicated `literasi_ilmu_pengetahuan` subtest (`subtests.json`, `materi.json`, `sw.js` v13), fixed `LIP Soshum` (`Jawaban: (b)`) & `LIP Saintek` #60 parsing -> 166/166 LIP questions (73 Saintek + 93 Soshum), total bank now **1,406 validated questions**.
- 2026-12-21: Extracted 314 cropped PK/PM diagram & table JPEGs (5.04 MB) into `assets/question-images/` using PyMuPDF full-width safe margins, linked `"gambar"` to 212 PK + 138 PM questions (350 total), bumped `SEED_BANK_VERSION` to `'2026-12-21-katkiel-v3-imgs'` and `sw.js` to `snbt-kebut-cache-v14`.
- 2026-12-21: Redesigned UI with anti-slop Sky Blue + Warm Amber palette (no radial glow dark mode), added Home Quick Start subtest tiles (`PU`/`PPU`/`PBM`/`PK`/`LIP`/`LBI`/`LBE`/`PM`), untimed `belajar_santai` mode with instant pembahasan per question, optional Web Audio sound effects (`js/services/sound.js`), and local-only Profile section in Settings (`sw.js` `v15`).
- 2026-12-21: Built inline SVG icon library (`js/ui/icons.js`), upgraded Home hero card, Quick Start bento tiles with tinted icon badges, quote strip, mini-stat cards, and Materi cards with matching subtest icons (`sw.js` `snbt-kebut-cache-v16`).
- 2026-12-21: Fixed Light Mode text contrast (`color: var(--text)` on `.page-title`, `.section-title`, `.ring-label`, `.stat-value`) and added `color-scheme` per theme (`sw.js` `snbt-kebut-cache-v18`). Verified both Dark and Light modes at `375x812` with 0 console errors and 0 horizontal overflow.
- 2026-12-21: Added new UTBK-style `benar_salah` table question type (radio buttons `Benar` | `Salah` per statement row) alongside existing types in `quizEngine.js`, `quizView.js`, `debriefView.js`, `backup.js`, `belajarView.js` (`Tipe Soal` filter), and `styles.css`. Converted 32 KatKiel B/S questions (19 PK + 13 PM) to `benar_salah`, detached 25 redundant static B/S table screenshots while preserving 2 `_teks_` stimulus diagrams (`SEED_BANK_VERSION = '2026-12-21-katkiel-v5-bs-clean'`, `sw.js` `snbt-kebut-cache-v20`). Note: live browser click-through for `benar_salah` was blocked by subagent quota (429), pending user manual check or retry.
- 2026-12-21: Changed default theme for new users to Light (`data-theme="light"`, `settings.js`, `manifest.json`), replaced `#belajar` top tabs with a 3-card chooser hub (`Latihan Soal`, `Tryout Simulasi`, `Materi Video` with `Coming Soon` badge) + back button, and added staggered `cardRise`, `sectionSwap`, and hover/press micro-transitions (`sw.js` `snbt-kebut-cache-v21`).
- 2026-12-21: Updating AI Studio runtime (npm/Express), improving mobile Google login error handling, scaling mobile UI to 70%, adding mobile launch splash & Ringan theme tip/lag detector, and polishing page headers + Home icons (unified Mulai Cepat color & frameless red streak flame) (`sw.js` `snbt-kebut-cache-v40`).
- 2026-12-21: Adding custom generated SNBT Kebut logo, redesigning Home streak card with warm ember emphasis, and switching Dark Mode to full OLED black (`sw.js` `snbt-kebut-cache-v41`).
