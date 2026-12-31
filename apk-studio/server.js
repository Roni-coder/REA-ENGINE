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
app.use(express.json({ limit: '10mb' }));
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

function parseManifestSummary(xml) {
  const permissions = [];
  for (const m of xml.matchAll(/<uses-permission[^>]+android:name="([^"]+)"/g)) {
    permissions.push(m[1]);
  }
  const components = { activities: [], services: [], receivers: [], providers: [] };
  for (const m of xml.matchAll(/<activity[^>]+android:name="([^"]+)"/g)) {
    components.activities.push(m[1]);
  }
  for (const m of xml.matchAll(/<service[^>]+android:name="([^"]+)"/g)) {
    components.services.push(m[1]);
  }
  for (const m of xml.matchAll(/<receiver[^>]+android:name="([^"]+)"/g)) {
    components.receivers.push(m[1]);
  }
  for (const m of xml.matchAll(/<provider[^>]+android:name="([^"]+)"/g)) {
    components.providers.push(m[1]);
  }
  const pkgMatch = xml.match(/package="([^"]+)"/);
  return {
    packageName: pkgMatch ? pkgMatch[1] : null,
    permissions: [...new Set(permissions)],
    components
  };
}

function detectEnginesAndObfuscation(allRelativePaths, javaFiles) {
  const engines = [];
  const has = (needle) => allRelativePaths.some((p) => p.includes(needle));
  if (has('libil2cpp.so') || has('global-metadata.dat')) engines.push('Unity (IL2CPP)');
  if (has('libflutter.so') || has('libapp.so')) engines.push('Flutter (Dart AOT)');
  if (has('index.android.bundle') || has('libhermes.so')) engines.push('React Native');
  if (has('libmono') || has('assemblies/')) engines.push('Xamarin / .NET');

  const shortNames = javaFiles.filter((f) => {
    const base = path.basename(f, '.java');
    return base.length <= 2;
  }).length;
  const obfuscationRatio = javaFiles.length > 0 ? Number((shortNames / javaFiles.length).toFixed(2)) : 0;

  return {
    engines,
    obfuscationSuspected: javaFiles.length >= 10 && obfuscationRatio >= 0.25,
    shortClassNameRatio: obfuscationRatio
  };
}

async function inspectNativeLibs(outDir) {
  const libs = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.name.endsWith('.so')) {
        const rel = path.relative(outDir, full);
        const stat = await fs.stat(full);
        libs.push({ path: rel, sizeBytes: stat.size, fullPath: full });
      }
    }
  }
  await walk(path.join(outDir, 'resources'));

  const results = [];
  for (const lib of libs.slice(0, 20)) {
    const info = { path: lib.path, sizeBytes: lib.sizeBytes, exportedSymbols: [] };
    try {
      const { stdout } = await execFileAsync('nm', ['-D', '--defined-only', lib.fullPath], {
        timeout: 10000,
        maxBuffer: 2 * 1024 * 1024
      });
      info.exportedSymbols = stdout
        .split('\n')
        .map((line) => line.trim().split(/\s+/).pop())
        .filter(Boolean)
        .slice(0, 30);
    } catch {
      info.note = 'Simbol native tidak dibaca (nm tidak tersedia atau binary di-strip). Gunakan Ghidra/Hopper/IDA untuk dekompilasi native.';
    }
    results.push(info);
  }
  return { count: libs.length, libraries: results };
}

async function runJadxFull(apkPath, outDir) {
  try {
    await execFileAsync('jadx', ['-d', outDir, '--show-bad-code', apkPath], {
      timeout: 180000,
      maxBuffer: 30 * 1024 * 1024
    });

    const javaFiles = [];
    const resourceFiles = [];
    async function walk(dir, target) {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (target.length < 500) await walk(full, target);
        } else {
          target.push(path.relative(outDir, full));
        }
      }
    }

    await walk(path.join(outDir, 'sources'), javaFiles);
    await walk(path.join(outDir, 'resources'), resourceFiles);

    let manifestXml = null;
    let manifestSummary = null;
    try {
      manifestXml = await fs.readFile(path.join(outDir, 'resources', 'AndroidManifest.xml'), 'utf8');
      manifestSummary = parseManifestSummary(manifestXml);
    } catch {
      manifestXml = null;
    }

    const codeSamples = [];
    const prioritized = [
      ...javaFiles.filter((f) => /MainActivity\.java$|Application\.java$/i.test(f)),
      ...javaFiles.filter((f) => !/MainActivity\.java$|Application\.java$/i.test(f))
    ].slice(0, 12);

    for (const rel of prioritized) {
      try {
        const content = await fs.readFile(path.join(outDir, rel), 'utf8');
        codeSamples.push({
          path: rel,
          content: content.slice(0, 4000)
        });
      } catch {
        continue;
      }
    }

    const native = await inspectNativeLibs(outDir);
    const detection = detectEnginesAndObfuscation(resourceFiles, javaFiles);

    return {
      available: true,
      fileCount: javaFiles.length,
      sampleFiles: javaFiles.slice(0, 120),
      codeSamples,
      manifestXml: manifestXml ? manifestXml.slice(0, 15000) : null,
      manifestSummary,
      native,
      detection
    };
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

    const jadx = await runJadxFull(apkPath, workDir);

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
    'Kamu adalah analis software senior. Berdasarkan data hasil inspeksi APK (REA + JADX + Manifest + Native .so + cuplikan kode Java) berikut,',
    'susun penjelasan alur kerja (workflow) aplikasi dalam Bahasa Indonesia yang sangat mudah dipahami:',
    '1. Ringkasan singkat fungsi, package name, izin penting, dan arsitektur APK',
    '2. Alur kerja langkah demi langkah (dari AndroidManifest/Activity utama ke kelas Java dan library native)',
    '3. Analisis engine (Unity/Flutter/React Native), library native (.so), serta indikasi obfuscation jika ada',
    '4. Penjelasan cuplikan kode Java penting yang tersedia',
    '5. Keterbatasan analisis statis & saran langkah berikutnya',
    '',
    'Data analisis JSON:',
    JSON.stringify(analysis).slice(0, 60000)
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
