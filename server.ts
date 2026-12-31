import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import {
  analyzeUploadedInputs,
  deleteSession,
  getFileDetail,
  getSession,
  listSessions,
  persistSession,
  searchSessionText,
  toSessionSummary,
} from "./server/analyzer.js";
import {
  buildCloneProject,
  buildCloneProjectZip,
  CloneBuilderError,
  validateCloneOptions,
} from "./server/cloneBuilder.js";
import {
  explainReaJsonWithAi,
  generateAiClonePlan,
  generateAiNetworkAnalysis,
  generateAiWorkflow,
  searchCodeWithAi,
} from "./server/gemini.js";
import {
  dispatchGitHubWorkflow,
  downloadAndExtractArtifactJson,
  GitHubRunnerError,
  listGitHubRunArtifacts,
  listGitHubRuns,
} from "./server/githubRunner.js";
import { parseDynamicCapture } from "./server/networkAnalyzer.js";

const PORT = 3000;
const HOST = "0.0.0.0";
const isProduction = process.env.NODE_ENV === "production";

const app = express();
app.use(express.json({ limit: "2mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024,
    files: 1000,
  },
});

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()) });
});

app.get("/api/sessions", (_req: Request, res: Response) => {
  res.json({ sessions: listSessions() });
});

app.post(
  "/api/analyze",
  upload.array("files", 1000),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files || files.length === 0) {
        res.status(400).json({ error: "Pilih minimal satu file, APK, ZIP, atau folder untuk dianalisis." });
        return;
      }

      let relativePaths: string[] = [];
      if (typeof req.body?.relativePaths === "string") {
        try {
          const parsed = JSON.parse(req.body.relativePaths);
          if (Array.isArray(parsed)) {
            relativePaths = parsed.map((v) => (typeof v === "string" ? v : ""));
          }
        } catch {
          relativePaths = [];
        }
      }

      const rawMode = String(req.body?.uploadMode ?? "files");
      const uploadMode =
        rawMode === "folder" || rawMode === "archive" || rawMode === "single"
          ? rawMode
          : files.length === 1
            ? "single"
            : "files";

      const inputs = files.map((file, idx) => ({
        relativePath: relativePaths[idx] || file.originalname || `file_${idx}`,
        buffer: file.buffer,
      }));

      const session = await analyzeUploadedInputs(inputs, uploadMode);
      res.status(201).json(toSessionSummary(session));
    } catch (error) {
      next(error);
    }
  },
);

app.get("/api/sessions/:sessionId", (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan atau sudah kedaluwarsa." });
    return;
  }
  res.json(toSessionSummary(session));
});

app.delete("/api/sessions/:sessionId", (req: Request, res: Response) => {
  const removed = deleteSession(String(req.params.sessionId));
  res.json({ removed });
});

app.get("/api/sessions/:sessionId/file", (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan." });
    return;
  }
  const filePath = typeof req.query.path === "string" ? req.query.path : "";
  if (!filePath) {
    res.status(400).json({ error: "Parameter path wajib diisi." });
    return;
  }
  const detail = getFileDetail(session, filePath);
  if (!detail) {
    res.status(404).json({ error: "File tidak ditemukan dalam sesi ini." });
    return;
  }
  res.json(detail);
});

app.get("/api/sessions/:sessionId/search", (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan." });
    return;
  }
  const q = typeof req.query.q === "string" ? req.query.q : "";
  res.json(searchSessionText(session, q));
});

app.get("/api/sessions/:sessionId/export", (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan." });
    return;
  }
  const safeName = session.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="rea-report-${safeName}.json"`);
  res.send(JSON.stringify(toSessionSummary(session), null, 2));
});

app.post("/api/sessions/:sessionId/ai/workflow", async (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan." });
    return;
  }
  try {
    const workflow = await generateAiWorkflow(session);
    res.json({ workflow });
  } catch (error) {
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : 500;
    const message = error instanceof Error ? error.message : "Gagal menyusun alur kerja dengan AI.";
    res.status(Number.isFinite(status) && status >= 400 ? status : 500).json({ error: message });
  }
});

app.post("/api/sessions/:sessionId/ai/search", async (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan." });
    return;
  }
  const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
  if (query.length < 2 || query.length > 600) {
    res.status(400).json({ error: "Masukkan pertanyaan pencarian kode antara 2 hingga 600 karakter." });
    return;
  }
  try {
    const result = await searchCodeWithAi(session, query);
    res.json(result);
  } catch (error) {
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : 500;
    const message = error instanceof Error ? error.message : "Gagal menjalankan pencarian kode AI.";
    res.status(Number.isFinite(status) && status >= 400 ? status : 500).json({ error: message });
  }
});

const captureUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 1,
  },
});

app.post(
  "/api/sessions/:sessionId/network/capture",
  captureUpload.single("capture"),
  (req: Request, res: Response) => {
    const session = getSession(String(req.params.sessionId));
    if (!session) {
      res.status(404).json({ error: "Sesi analisis tidak ditemukan." });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "Pilih file rekaman jaringan (.har, .json, atau log teks)." });
      return;
    }
    try {
      const report = parseDynamicCapture(
        file.originalname || "capture.har",
        new Uint8Array(file.buffer),
        session.network,
      );
      session.dynamicCapture = report;
      persistSession(session);
      res.status(201).json({ dynamicCapture: report });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Gagal memproses file rekaman jaringan.";
      res.status(400).json({ error: message });
    }
  },
);

app.delete("/api/sessions/:sessionId/network/capture", (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan." });
    return;
  }
  session.dynamicCapture = null;
  persistSession(session);
  res.json({ removed: true });
});

app.post("/api/sessions/:sessionId/ai/network", async (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan." });
    return;
  }
  try {
    const network = await generateAiNetworkAnalysis(session);
    res.json({ network });
  } catch (error) {
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : 500;
    const message =
      error instanceof Error ? error.message : "Gagal melacak alur komunikasi server dengan AI.";
    res.status(Number.isFinite(status) && status >= 400 ? status : 500).json({ error: message });
  }
});

app.post("/api/sessions/:sessionId/clone/preview", (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan atau sudah kedaluwarsa." });
    return;
  }
  try {
    const preview = buildCloneProject(session, req.body?.options ?? req.body);
    res.json({ preview });
  } catch (error) {
    sendRouteError(res, error, "Gagal menyusun pratinjau proyek clone.");
  }
});

app.post("/api/sessions/:sessionId/clone/export", async (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan atau sudah kedaluwarsa." });
    return;
  }
  try {
    const { fileName, bytes } = await buildCloneProjectZip(session, req.body?.options ?? req.body);
    const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${safeFileName}"`);
    res.setHeader("Content-Length", String(bytes.byteLength));
    res.send(Buffer.from(bytes));
  } catch (error) {
    sendRouteError(res, error, "Gagal membuat arsip ZIP proyek clone.");
  }
});

app.post("/api/sessions/:sessionId/clone/ai-plan", async (req: Request, res: Response) => {
  const session = getSession(String(req.params.sessionId));
  if (!session) {
    res.status(404).json({ error: "Sesi analisis tidak ditemukan atau sudah kedaluwarsa." });
    return;
  }
  try {
    const options = validateCloneOptions(req.body?.options ?? req.body, session);
    const clonePlan = await generateAiClonePlan(session, options);
    const preview = buildCloneProject(session, options);
    res.json({ clonePlan, preview });
  } catch (error) {
    sendRouteError(res, error, "Gagal menyusun blueprint rekonstruksi dengan AI.");
  }
});

function readGitHubToken(req: Request): string {
  const headerToken = req.header("x-github-token");
  if (typeof headerToken === "string" && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const auth = req.header("authorization");
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

function sendRouteError(res: Response, error: unknown, fallback: string): void {
  const status =
    error instanceof GitHubRunnerError || error instanceof CloneBuilderError
      ? error.status
      : typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status?: unknown }).status)
        : 500;
  const message = error instanceof Error ? error.message : fallback;
  res.status(Number.isFinite(status) && status >= 400 ? status : 500).json({ error: message });
}

app.post("/api/github/dispatch", async (req: Request, res: Response) => {
  try {
    const result = await dispatchGitHubWorkflow({
      token: readGitHubToken(req),
      owner: String(req.body?.owner ?? ""),
      repo: String(req.body?.repo ?? ""),
      workflow: String(req.body?.workflow ?? "rea-analyze.yml"),
      branch: String(req.body?.branch ?? "main"),
      apkUrl: String(req.body?.apkUrl ?? ""),
    });
    res.status(202).json(result);
  } catch (error) {
    sendRouteError(res, error, "Gagal memicu workflow GitHub Actions.");
  }
});

app.get("/api/github/runs", async (req: Request, res: Response) => {
  try {
    const runs = await listGitHubRuns({
      token: readGitHubToken(req),
      owner: String(req.query.owner ?? ""),
      repo: String(req.query.repo ?? ""),
      perPage: Number(req.query.perPage ?? 5),
    });
    res.json({ runs });
  } catch (error) {
    sendRouteError(res, error, "Gagal memuat status workflow runs dari GitHub.");
  }
});

app.get("/api/github/runs/:runId/artifacts", async (req: Request, res: Response) => {
  try {
    const artifacts = await listGitHubRunArtifacts({
      token: readGitHubToken(req),
      owner: String(req.query.owner ?? ""),
      repo: String(req.query.repo ?? ""),
      runId: Number(req.params.runId),
    });
    res.json({ artifacts });
  } catch (error) {
    sendRouteError(res, error, "Gagal memuat daftar artifact dari GitHub.");
  }
});

app.post("/api/github/artifacts/:artifactId/extract", async (req: Request, res: Response) => {
  try {
    const artifact = await downloadAndExtractArtifactJson({
      token: readGitHubToken(req),
      owner: String(req.body?.owner ?? ""),
      repo: String(req.body?.repo ?? ""),
      artifactId: Number(req.params.artifactId),
    });
    res.json({ artifact });
  } catch (error) {
    sendRouteError(res, error, "Gagal mengunduh atau mengekstrak artifact JSON.");
  }
});

app.post("/api/github/explain", async (req: Request, res: Response) => {
  const rawJson = typeof req.body?.rawJson === "string" ? req.body.rawJson : "";
  const sourceLabel =
    typeof req.body?.sourceLabel === "string" && req.body.sourceLabel.trim()
      ? req.body.sourceLabel.trim().slice(0, 120)
      : "rea-result.json";
  if (rawJson.trim().length < 2) {
    res.status(400).json({ error: "Tidak ada isi JSON hasil analisis untuk dijelaskan." });
    return;
  }
  if (rawJson.length > 350_000) {
    res.status(413).json({ error: "Isi JSON terlalu besar untuk dikirim ke AI (maks. 350 KB teks)." });
    return;
  }
  try {
    const explanation = await explainReaJsonWithAi(rawJson, sourceLabel);
    res.json({ explanation });
  } catch (error) {
    sendRouteError(res, error, "Gagal menjelaskan hasil JSON dengan Gemini AI.");
  }
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    const msg =
      err.code === "LIMIT_FILE_SIZE"
        ? "Ukuran file melebihi batas 100 MB."
        : `Gagal menerima file: ${err.message}`;
    res.status(400).json({ error: msg });
    return;
  }
  const message = err instanceof Error ? err.message : "Terjadi kesalahan internal pada server.";
  console.error("[REA Server Error]", err);
  res.status(500).json({ error: message });
});

async function startServer(): Promise<void> {
  const distDir = resolve(process.cwd(), "dist");
  if (isProduction && existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req: Request, res: Response) => {
      res.sendFile(resolve(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`REA Studio server berjalan di http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Gagal menjalankan REA Studio:", err);
  process.exit(1);
});
