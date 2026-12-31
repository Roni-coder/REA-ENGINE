import cors from 'cors';
import express from 'express';
import multer from 'multer';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(process.cwd(), 'public')));

const upload = multer({
  dest: path.join(os.tmpdir(), 'rea-apk-uploads'),
  limits: { fileSize: 200 * 1024 * 1024 }
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    reaCli: process.env.REA_CLI_PATH || 'npx -y rea-agents@latest'
  });
});

async function runReaInspect(apkPath) {
  const reaCli = process.env.REA_CLI_PATH;
  const cmd = reaCli ? reaCli : 'npx';
  const args = reaCli
    ? ['inspect-artifact', apkPath, '--json']
    : ['-y', 'rea-agents@latest', 'inspect-artifact', apkPath, '--json'];

  const { stdout, stderr } = await execFileAsync(cmd, args, {
    timeout: 120000,
    maxBuffer: 20 * 1024 * 1024
  });

  try {
    return { ok: true, evidence: JSON.parse(stdout), stderr: stderr?.trim() || null };
  } catch {
    return { ok: true, rawOutput: stdout.slice(0, 50000), stderr: stderr?.trim() || null };
  }
}

async function runJadxIfAvailable(apkPath, outDir) {
  try {
    await execFileAsync('jadx', ['-d', outDir, '--no-res', '--show-bad-code', apkPath], {
      timeout: 180000,
      maxBuffer: 20 * 1024 * 1024
    });

    const javaFiles = [];
    async function walk(dir) {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (javaFiles.length < 300) await walk(full);
        } else if (entry.name.endsWith('.java')) {
          javaFiles.push(path.relative(outDir, full));
        }
      }
    }
    const sourcesDir = path.join(outDir, 'sources');
    await walk(sourcesDir);
    return { available: true, fileCount: javaFiles.length, sampleFiles: javaFiles.slice(0, 80) };
  } catch (err) {
    return {
      available: false,
      reason: err.code === 'ENOENT' ? 'JADX belum terpasang di server.' : err.message
    };
  }
}

app.post('/api/analyze', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'File APK wajib diunggah (field: file).' });
  }

  const apkPath = req.file.path;
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rea-jadx-'));

  try {
    const rea = await runReaInspect(apkPath).catch((err) => ({
      ok: false,
      error: err.message
    }));

    const jadx = await runJadxIfAvailable(apkPath, workDir);

    res.json({
      fileName: req.file.originalname,
      sizeBytes: req.file.size,
      rea,
      jadx,
      analyzedAt: new Date().toISOString()
    });
  } finally {
    await fs.rm(apkPath, { force: true }).catch(() => {});
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
});

app.post('/api/ai-workflow', async (req, res) => {
  const { analysis, apiKey: clientApiKey } = req.body || {};
  const apiKey = clientApiKey || process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.status(400).json({
      error: 'Gemini API Key belum diatur. Masukkan API Key di aplikasi atau set env GEMINI_API_KEY di server.'
    });
  }
  if (!analysis) {
    return res.status(400).json({ error: 'Data analisis APK tidak ditemukan.' });
  }

  const prompt = [
    'Kamu adalah analis software senior. Berdasarkan data hasil inspeksi APK (REA + JADX) berikut,',
    'susun penjelasan alur kerja (workflow) aplikasi dalam Bahasa Indonesia yang sangat mudah dipahami:',
    '1. Ringkasan singkat fungsi & struktur utama APK',
    '2. Alur kerja langkah demi langkah (dari titik masuk hingga komponen/library utama)',
    '3. Daftar temuan penting (engine, library native, file/package menonjol)',
    '4. Keterbatasan analisis statis & saran langkah berikutnya',
    '',
    'Data analisis JSON:',
    JSON.stringify(analysis).slice(0, 40000)
  ].join('\n');

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(502).json({ error: 'Gagal memanggil Gemini API', details: errText });
    }

    const data = await response.json();
    const workflow = data.candidates?.[0]?.content?.parts?.[0]?.text || 'Tidak ada respons dari AI.';
    res.json({ workflow });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`REA APK Studio berjalan di http://localhost:${PORT}`);
});
