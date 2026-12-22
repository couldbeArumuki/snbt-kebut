import test from 'node:test';
import assert from 'node:assert/strict';
import {
  renderAvatarHtml,
  sanitizeExternalUrl,
  sanitizeMediaUrl
} from '../js/ui/components.js';
import {
  validateMateriPayload,
  validateQuestionsPayload,
  importQuestionsJson
} from '../js/services/backup.js';
import { sanitizeSettings } from '../js/state/settings.js';
import { extractYouTubeId } from '../js/ui/materiPlayerView.js';

test('sanitizeExternalUrl blocks dangerous schemes and control characters while allowing HTTP/HTTPS', () => {
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeExternalUrl('  JaVaScRiPt:alert(1) '), '');
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeExternalUrl('vbscript:msgbox(1)'), '');
  assert.equal(sanitizeExternalUrl('https://evil.com\nX-Injected: true'), '');
  assert.equal(sanitizeExternalUrl('http://example.com/a', { httpsOnly: true }), '');
  assert.equal(sanitizeExternalUrl('https://kemdikbud.go.id/snbt'), 'https://kemdikbud.go.id/snbt');
  assert.equal(sanitizeExternalUrl('http://example.com/docs'), 'http://example.com/docs');
});

test('sanitizeMediaUrl permits safe local assets and HTTPS URLs while blocking traversal and active content schemes', () => {
  assert.equal(sanitizeMediaUrl('./assets/img/diagram.png'), './assets/img/diagram.png');
  assert.equal(sanitizeMediaUrl('assets/img/diagram.png'), './assets/img/diagram.png');
  assert.equal(sanitizeMediaUrl('./assets/../secret.json'), '');
  assert.equal(sanitizeMediaUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeMediaUrl('data:image/svg+xml,<svg onload=alert(1)>'), '');
  assert.equal(sanitizeMediaUrl('https://cdn.example.com/fig1.webp'), 'https://cdn.example.com/fig1.webp');
});

test('renderAvatarHtml emits no inline onerror handler and escapes untrusted user names and photo URLs', () => {
  const safeHtml = renderAvatarHtml({
    name: '<script>alert(1)</script>',
    photoUrl: 'https://lh3.googleusercontent.com/a/avatar.png'
  });
  assert.equal(safeHtml.includes('onerror='), false);
  assert.equal(safeHtml.includes('<script>'), false);
  assert.equal(safeHtml.includes('https://lh3.googleusercontent.com/a/avatar.png'), true);

  const blockedPhotoHtml = renderAvatarHtml({
    name: 'Raka',
    photoUrl: 'javascript:alert(1)'
  });
  assert.equal(blockedPhotoHtml.includes('<img'), false);
  assert.equal(blockedPhotoHtml.includes('javascript:'), false);
});

test('extractYouTubeId rejects non-YouTube domains and active URI schemes', () => {
  assert.equal(extractYouTubeId('javascript:alert(1)'), '');
  assert.equal(extractYouTubeId('https://evil.com/youtu.be/dQw4w9WgXcQ'), '');
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
});

test('validateQuestionsPayload rejects unsafe gambar schemes and validateMateriPayload strips unsafe sumber links', async () => {
  const badQuestion = [{
    id: 'q-xss-1',
    subtest: 'pu',
    topik: 'Logika',
    tipe: 'pilihan_ganda',
    soal: 'Test?',
    opsi: ['A', 'B'],
    jawaban_benar: 'A',
    pembahasan: 'Pembahasan',
    tingkat: 'mudah',
    gambar: 'javascript:alert(1)'
  }];
  const qRes = validateQuestionsPayload(badQuestion);
  assert.equal(qRes.valid, false);
  assert.ok(qRes.errors.some((e) => e.includes('gambar')));

  const multiColGood = [{
    id: 'q-multi-1',
    subtest: 'pm',
    topik: 'Fungsi Kuadrat',
    tipe: 'isian_singkat',
    soal: 'Tentukan nilai k dan p',
    isian_kolom: [{ label: 'k =' }, { label: 'p =' }],
    jawaban_benar: ['-1/2', '10,5'],
    pembahasan: 'Solusi',
    tingkat: 'sedang',
    gambar: './assets/question-images/pm_p386_teks_1.jpg',
    gambar_tambahan: ['./assets/question-images/pm_p396_q31_1.jpg']
  }];
  const multiGoodRes = validateQuestionsPayload(multiColGood);
  assert.equal(multiGoodRes.valid, true);
  assert.deepEqual(multiGoodRes.items[0].gambar_tambahan, ['./assets/question-images/pm_p396_q31_1.jpg']);

  const badExtraImg = [{
    ...multiColGood[0],
    id: 'q-xss-2',
    gambar_tambahan: ['./assets/../secret.json']
  }];
  assert.equal(validateQuestionsPayload(badExtraImg).valid, false);

  const mixedMateri = [{
    id: 'mat-xss-1',
    subtest: 'pu',
    judul: 'Materi Logika',
    youtube_video_id: 'https://evil.com/watch?v=dQw4w9WgXcQ',
    sumber: [
      { nama: 'XSS', url: 'javascript:alert(1)' },
      { nama: 'Resmi', url: 'https://snpmb.bppp.kemdikbud.go.id/' }
    ]
  }];
  const mRes = validateMateriPayload(mixedMateri);
  assert.equal(mRes.valid, true);
  assert.equal(mRes.items[0].youtube_video_id, '');
  assert.deepEqual(mRes.items[0].sumber, [
    { nama: 'Resmi', url: 'https://snpmb.bppp.kemdikbud.go.id/' }
  ]);

  const tooBig = await importQuestionsJson('[' + ' '.repeat(15 * 1024 * 1024) + ']');
  assert.equal(tooBig.ok, false);

  const tryoutOnlyRes = validateQuestionsPayload([{
    id: 'to-import-1',
    subtest: 'pengetahuan_kuantitatif',
    topik: 'Aljabar',
    tipe: 'pilihan_ganda',
    soal: 'Berapa 2 + 2?',
    opsi: ['3', '4'],
    jawaban_benar: '4',
    pembahasan: '2 + 2 = 4',
    tingkat: 'mudah',
    hanya_tryout: true,
    pool: 'tryout'
  }]);
  assert.equal(tryoutOnlyRes.valid, true);
  assert.equal(tryoutOnlyRes.items[0].hanya_tryout, true);
  assert.equal(tryoutOnlyRes.items[0].pool, 'tryout');
});

test('sanitizeSettings neutralizes invalid themes, photo URLs, dates, and out-of-bounds numbers', () => {
  const sanitized = sanitizeSettings({
    theme: 'hacker" onclick="alert(1)',
    uiStyle: 'neon',
    profileName: 'A'.repeat(100),
    profilePhotoUrl: 'http://insecure.example.com/a.jpg',
    dailyGoalQuestions: 99999,
    dailyGoalMateri: -5,
    utbkDate: 'not-a-date',
    reminderTime: '99:99',
    geminiApiKey: ' AIzaTestKey \n '
  });
  assert.equal(sanitized.theme, 'light');
  assert.equal(sanitized.uiStyle, 'glass');
  assert.equal(sanitized.profileName.length, 40);
  assert.equal(sanitized.profilePhotoUrl, '');
  assert.equal(sanitized.dailyGoalQuestions, 200);
  assert.equal(sanitized.dailyGoalMateri, 1);
  assert.equal(sanitized.utbkDate, '2027-05-15');
  assert.equal(sanitized.reminderTime, '19:30');
  assert.equal(sanitized.geminiApiKey, 'AIzaTestKey');
});
