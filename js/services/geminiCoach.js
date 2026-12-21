export const GEMINI_MODEL = 'gemini-3.5-flash';
const REQUEST_TIMEOUT_MS = 25000;

function getEndpoint(apiKey) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
}

async function callGemini(apiKey, promptText, maxOutputTokens = 2048) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('API key Gemini belum diisi di Pengaturan.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Kamu sedang offline. AI Coach membutuhkan koneksi internet.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(getEndpoint(cleanKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens
        }
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw new Error('API key tidak valid atau tidak punya izin akses Gemini API.');
      }
      if (res.status === 429) {
        throw new Error('Batas kuota (rate limit) Gemini tercapai. Tunggu sebentar lalu coba lagi.');
      }
      throw new Error(data?.error?.message || `Gagal menghubungi Gemini (HTTP ${res.status}).`);
    }

    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n').trim();
    if (!text) {
      throw new Error('Respons dari Gemini kosong. Coba lagi.');
    }
    return text;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Koneksi ke Gemini timeout. Cek jaringan lalu coba lagi.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function testGeminiConnection(apiKey) {
  const reply = await callGemini(apiKey, 'Balas hanya dengan satu kalimat singkat dalam Bahasa Indonesia: Koneksi Gemini untuk SNBT Kebut berhasil.', 64);
  return { ok: true, model: GEMINI_MODEL, reply };
}

export async function requestAiDebrief({ apiKey, session, attempts, layerA }) {
  const wrongSummary = layerA.wrongAttempts.slice(0, 15).map((a, idx) => ({
    no: idx + 1,
    subtest: a.subtest,
    topik: a.topik,
    soal: a.soal,
    jawaban_kamu: a.userAnswer,
    jawaban_benar: a.correctAnswer,
    waktu_detik: Math.round((a.timeSpentMs || 0) / 1000),
    pembahasan_tersimpan: a.pembahasan
  }));

  const slowSummary = layerA.slowQuestions.map((s) => ({
    topik: s.topik,
    waktu_detik: s.timeSpentSec,
    rata_rata_sesi_detik: s.avgSec,
    benar: s.isCorrect
  }));

  const compactData = {
    sesi: session.title,
    mode: session.mode,
    skor: `${layerA.correctCount}/${layerA.totalQuestions} (${layerA.accuracyPercent}%)`,
    rata_rata_waktu_detik: layerA.avgTimeSec,
    topik_terlemah: layerA.weakestTopic ? `${layerA.weakestTopic.topik} (${layerA.weakestTopic.accuracy}%)` : 'Tidak ada',
    soal_lambat: slowSummary,
    daftar_soal_salah: wrongSummary,
    total_soal_diubah_jawabannya: attempts.reduce((sum, a) => sum + (a.answerChangedCount || 0), 0)
  };

  const prompt = `Kamu adalah mentor belajar UTBK-SNBT untuk siswa SMA di Indonesia.
Gunakan Bahasa Indonesia yang santai, suportif, jujur, lugas, tanpa basa-basi atau pujian kosong. Jangan pakai karakter em dash.
ATURAN WAJIB KEBENARAN KUNCI: Perlakukan field "jawaban_benar" pada data sebagai kebenaran utama. Jika menurutmu kunci jawaban mungkin keliru, WAJIB tuliskan kalimat "kunci jawaban ini patut dicek ulang" secara eksplisit dan tetap hormati data sumber, jangan membantah diam-diam.

Format output WAJIB persis mengikuti 5 bagian bernomor berikut:
1. Ringkasan singkat performa (2-3 kalimat saja, jujur berdasar angka).
2. Untuk setiap soal salah: jelaskan kenapa jawabanmu salah (diagnosis kesalahan penalaran), cara ngerjain yang benar langkah demi langkah, dan trik atau shortcut kalau ada. (Jika tidak ada soal salah, sebutkan cara menjaga akurasi agar tidak ceroboh).
3. Soal yang makan waktu terlalu lama: saran strategi kapan sebaiknya skip, tandai ragu-ragu, dan lanjut.
4. Pola kesalahan berulang yang terdeteksi dari data sesi ini.
5. 2-3 aksi konkret untuk sesi berikutnya.

Data sesi siswa (JSON):
${JSON.stringify(compactData)}`;

  const text = await callGemini(apiKey, prompt, 2400);
  return {
    model: GEMINI_MODEL,
    generatedAt: Date.now(),
    text
  };
}

export async function requestAiExplainQuestion({ apiKey, attempt }) {
  const payload = {
    subtest: attempt.subtest || '',
    topik: attempt.topik || '',
    tipe: attempt.tipe || '',
    stimulus: attempt.teks_stimulus || '',
    soal: attempt.soal || '',
    pernyataan: Array.isArray(attempt.pernyataan) ? attempt.pernyataan : undefined,
    jawaban_kamu: attempt.userAnswer,
    jawaban_benar: attempt.correctAnswer,
    status: attempt.isCorrect ? 'Benar' : 'Salah',
    waktu_detik: Math.round((attempt.timeSpentMs || 0) / 1000),
    pembahasan_tersimpan: attempt.pembahasan || ''
  };

  const prompt = `Kamu adalah tutor UTBK-SNBT yang ramah, tajam, dan ringkas untuk siswa SMA Indonesia.
Gunakan Bahasa Indonesia santai, jelas, langsung ke inti, tanpa em dash.
ATURAN WAJIB KEBENARAN KUNCI: Anggap "jawaban_benar" sebagai acuan utama. Jika menurutmu kunci jawaban mungkin keliru, tuliskan secara eksplisit "kunci jawaban ini patut dicek ulang".

Bedah soal ini dengan format 4 bagian bernomor:
1. Konsep inti yang sedang diuji (1-2 kalimat).
2. Kenapa jawabanmu ${attempt.isCorrect ? 'sudah tepat (dan jebakan apa yang berhasil kamu hindari)' : 'bisa keliru (diagnosis kesalahan logika/bacaan/hitung)'}.
3. Langkah pengerjaan yang paling jelas sampai ketemu jawaban benar.
4. Trik cepat / pola soal serupa untuk UTBK berikutnya (1-2 kalimat).

Data soal (JSON):
${JSON.stringify(payload)}`;

  const text = await callGemini(apiKey, prompt, 1200);
  return {
    model: GEMINI_MODEL,
    generatedAt: Date.now(),
    text
  };
}

