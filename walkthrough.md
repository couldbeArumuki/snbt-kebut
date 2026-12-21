# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Missing Security Headers & Script Policy | `server.js`, `index.html`, `js/boot.js` | 12 | Responses lacked `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, exposed `X-Powered-By`, and used an inline `<script>` in `<head>`. | Medium | Fixed | Moved the startup script to `js/boot.js`, disabled `X-Powered-By`, denied dotfiles on static mounts, added safe error handling, and enabled strict security headers (`script-src` without `'unsafe-inline'`, `script-src-attr 'none'`, `object-src 'none'`). |
| Unvalidated External & Media Links | `js/ui/materiPlayerView.js`, `js/ui/quizView.js`, `js/ui/debriefView.js`, `js/ui/belajarView.js`, `js/ui/components.js` | 195 | Imported source URLs (`sumber`) and question image URLs (`gambar`) were rendered into `href` / `src` attributes without checking the URI scheme, and avatar fallbacks used inline `onerror`. | High | Fixed | Added `sanitizeExternalUrl()` (`http:`/`https:` only) and `sanitizeMediaUrl()` (relative `./assets/` or HTTP/HTTPS only), removed inline `onerror` in favor of a delegated document listener, and tightened `extractYouTubeId()` hostnames. |
| Permissive JSON Import & Storage Reconstruction | `js/services/backup.js` | 305 | Imported progress/question/materi JSON payloads had no size cap, accepted arbitrary keys via object spreads, and wrote unvalidated `attempts`/`dailyActivity`/`gambar`/`youtube_video_id` into IndexedDB. | Medium | Fixed | Enforced a 15 MB import limit, stripped dangerous keys during parsing, enforced URL/bounds validation across questions and materi, and rebuilt allowlisted record shapes for sessions, attempts, daily activity, and profile data. |
| Unsanitized Local Settings | `js/state/settings.js` | 21 | Settings loaded from `localStorage` were merged raw without checking types, date/time formats, numeric bounds, or photo URL protocols. | Low | Fixed | Added `sanitizeSettings()` on both load and save to constrain themes, styles, numeric bounds, `YYYY-MM-DD` / `HH:MM` formats, and `https://` avatar URLs. |
| Unbounded Cloud Restore & Cheer Target Check | `firestore.rules`, `js/services/firebaseClient.js` | 259 | Cheer creation checked only document existence rather than opt-in leaderboard visibility, backup dates lacked `YYYY-MM-DD` pattern enforcement, and client restore merged arrays without filtering element types. | Low | Fixed | Required `showOnLeaderboard == true` on the cheer recipient document, enforced date format regexes in Firestore rules, and filtered/clamped restored cloud backup values in `firebaseClient.js`. |
| Unvalidated Hash Route Parameters | `js/app.js` | 51 | Route parameters from URL hashes (`#materi/...`, `#debrief/...`) were passed straight to handlers without decoding error handling or character checks. | Low | Fixed | Added `safeRouteParam()` to safely decode URI components and allow only bounded safe identifier characters. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| HTML & Math Rendering | `js/ui/components.js` | All user- and content-supplied text is escaped via `escapeHtml()`, while `renderMathTextHtml()` preserves only attribute-less allowlisted MathML tags and escapes malformed or scripted markup. |
| Database Access & Privacy | `firestore.rules` | Default-deny fallback blocks all unmatched paths; public `/leaderboard` entries exclude PII (emails live solely in owner-only `/userPrivate/{uid}`); verified-email ownership, server timestamps, strict field whitelists, and numeric invariants are enforced server-side. |
| Dependency Audit | `package.json`, `bun.lock` | `bun audit` checked all 157 resolved packages with 0 known vulnerabilities. |
| Client API Key Handling | `js/services/geminiCoach.js`, `js/services/backup.js` | The optional personal Gemini API key stays solely in the learner's local browser storage (`localStorage`), is excluded from exported JSON backups and cloud saves, and is never shipped in source code. |

---

## PoC Verification

### 1. Malicious Scheme Injection in Imported Links & Question Illustrations
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe URI Scheme in Rendered Anchor / Image |
| Impact | High |
| Affected File | `js/ui/materiPlayerView.js:195`, `js/services/backup.js:92` |
| Test Scenario | Imported materi or question JSON containing `"url": "javascript:alert(1)"` or `"gambar": "javascript:alert(1)"` |

#### How It Was Fixed
Added `sanitizeExternalUrl()` and `sanitizeMediaUrl()` in `js/ui/components.js`, enforced them during JSON import validation in `js/services/backup.js`, and re-checked them at render time in `materiPlayerView.js`, `quizView.js`, `debriefView.js`, and `belajarView.js`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload enters `validateQuestionsPayload()` / `validateMateriPayload()` in `js/services/backup.js` | Untrusted URL evaluated |
| 2 | `sanitizeMediaUrl('javascript:alert(1)')` / `sanitizeExternalUrl('javascript:alert(1)')` parses the scheme and rejects non-HTTP/HTTPS/asset values | Returns `''` / validation error |
| 3 | Render views call `sanitizeExternalUrl()` / `sanitizeMediaUrl()` before creating `href` or `<img>` | **Handled Safely** (no executable `javascript:` link or `<img>` emitted) |

#### Conclusion
**Fix Verified** - Automated unit tests in `tests/security.test.js` confirm unsafe schemes and path-traversal strings are rejected at both import and render boundaries.

### 2. Inline Script / Event Execution & Missing HTTP Security Headers
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Content Security Policy & Inline Script Execution |
| Impact | Medium |
| Affected File | `server.js:12`, `index.html:15`, `js/ui/components.js:171` |
| Test Scenario | Any injected inline `<script>` or inline `onerror=` HTML attribute evaluated by browser |

#### How It Was Fixed
Moved the synchronous startup script from `index.html` into `js/boot.js`, replaced the inline `onerror` attribute on avatar images with a delegated capture listener in `js/ui/components.js`, and configured Express middleware in `server.js` to send `Content-Security-Policy` (`script-src 'self' https://www.gstatic.com https://apis.google.com; script-src-attr 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Browser requests `/` or SPA route from `server.js` | Security header middleware executes |
| 2 | Server sets strict `Content-Security-Policy` without `'unsafe-inline'` scripts and with `script-src-attr 'none'` | Response hardened |
| 3 | Legitimate scripts load from `'self'` / Firebase CDN (`js/boot.js`, `js/app.js`), while any inline script/attribute is blocked by browser CSP | **Handled Safely** |

#### Conclusion
**Fix Verified** - Live HTTP inspection on port 3000 and Chromium verification confirm CSP and security headers are delivered cleanly with zero CSP or runtime errors.

### 3. Oversized or Tampered Progress Backup JSON Import
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unbounded Import Payload & Unfiltered Record Spread |
| Impact | Medium |
| Affected File | `js/services/backup.js:305` |
| Test Scenario | Importing a >15 MB JSON string or tampered backup containing invalid `gambar` schemes, `__proto__` keys, or inflated XP/attempt fields |

#### How It Was Fixed
Enforced `MAX_IMPORT_BYTES` (15 MB), filtered prototype-polluting keys during `JSON.parse`, and rebuilt sanitized, allowlisted records via `sanitizeSessionRecord()`, `sanitizeAttemptRecord()`, and `sanitizeDailyRecord()`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload enters `importProgressJson()` / `importQuestionsJson()` in `js/services/backup.js` | Size and JSON syntax checked |
| 2 | `safeJsonParse()` rejects payloads >15 MB and strips `__proto__` / `constructor` / `prototype` keys | Oversized / polluted input blocked |
| 3 | Record sanitizers validate media URLs, string bounds, types, and XP caps before IndexedDB write | **Handled Safely** |

#### Conclusion
**Fix Verified** - Unit tests confirm oversized imports fail cleanly and tampered fields are clamped or rejected before storage.
