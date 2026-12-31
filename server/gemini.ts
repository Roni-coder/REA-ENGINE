import { GoogleGenAI } from "@google/genai";
import type {
  AiSearchResult,
  CallChainFlow,
  CloneBlueprintAiPlan,
  CloneProjectOptions,
  GitHubReaExplanation,
  StaticNetworkProfile,
  WorkflowMap,
} from "../shared/types.js";
import { persistSession, type StoredSession } from "./analyzer.js";

const DEFAULT_MODEL = "gemini-helium";

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length === 0) {
    const err = new Error(
      "GEMINI_API_KEY belum terkonfigurasi. Silakan periksa panel Settings > Secrets.",
    );
    (err as Error & { status?: number }).status = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function formatGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const explicitStatus =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: unknown }).status)
      : NaN;

  if (raw.includes("API_KEY_INVALID") || raw.includes("PERMISSION_DENIED") || explicitStatus === 403) {
    return {
      status: 403,
      message: "Kunci API Gemini tidak valid atau akses ditolak. Periksa API key di Settings > Secrets.",
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || explicitStatus === 429) {
    return {
      status: 429,
      message: "Kuota Gemini API sedang penuh (429). Coba lagi sebentar atau pilih API key dengan kuota lebih tinggi di Settings > Secrets.",
    };
  }
  if (explicitStatus === 503) {
    return { status: 503, message: raw };
  }
  return {
    status: Number.isFinite(explicitStatus) && explicitStatus >= 400 ? explicitStatus : 500,
    message: `Gagal menghubungi layanan AI: ${raw}`,
  };
}

function buildWorkflowContext(session: StoredSession): string {
  const parts: string[] = [
    `Nama Artefak: ${session.name}`,
    `Format: ${session.primaryFormat.label}`,
    `Total File: ${session.stats.totalFiles}, Kode: ${session.stats.codeFiles}, DEX: ${session.stats.dexFiles}, Native: ${session.stats.nativeFiles}, Resource: ${session.stats.resourceFiles}`,
  ];

  if (session.manifest) {
    const m = session.manifest;
    parts.push(
      "",
      "=== AndroidManifest.xml (terdekode) ===",
      `Package: ${m.packageName ?? "?"}`,
      `Version: ${m.versionName ?? "?"} (${m.versionCode ?? "?"}), SDK: ${m.minSdkVersion ?? "?"}-${m.targetSdkVersion ?? "?"}`,
      `Launcher: ${m.launcherActivities.join(", ") || "-"}`,
      `Activities (${m.activities.length}): ${m.activities.slice(0, 30).map((a) => a.name).join(", ")}`,
      `Services (${m.services.length}): ${m.services.slice(0, 20).map((s) => s.name).join(", ")}`,
      `Receivers (${m.receivers.length}): ${m.receivers.slice(0, 20).map((r) => r.name).join(", ")}`,
      `Permissions (${m.permissions.length}): ${m.permissions.slice(0, 30).join(", ")}`,
    );
  }

  if (session.dexSummaries.length > 0) {
    parts.push("", "=== Ringkasan Bytecode DEX ===");
    for (const d of session.dexSummaries.slice(0, 4)) {
      parts.push(
        `File: ${d.fileName} (${d.classCount} kelas, ${d.methodCount} metode)`,
        `Paket teratas: ${d.packages.slice(0, 20).map((p) => `${p.packageName}(${p.classCount})`).join(", ")}`,
        `Contoh kelas: ${d.classes.slice(0, 40).map((c) => `${c.name}[${c.methods.slice(0, 5).map((m) => m.name).join(",")}]`).join(" | ")}`,
        `URL: ${d.urls.slice(0, 20).join(", ")}`,
      );
    }
  }

  parts.push("", "=== Daftar File Penting ===");
  const sampleFiles = session.files
    .filter((f) => f.category === "manifest" || f.category === "code" || f.category === "config" || f.category === "native")
    .slice(0, 90);
  for (const f of sampleFiles) {
    const syms = f.symbols.length > 0 ? ` | simbol: ${f.symbols.slice(0, 6).join(", ")}` : "";
    const imps = f.imports.length > 0 ? ` | import: ${f.imports.slice(0, 5).join(", ")}` : "";
    parts.push(`- ${f.path} (${f.category}, ${f.lineCount} baris)${syms}${imps}`);
  }

  if (session.discoveredUrls.length > 0) {
    parts.push("", `=== URL Ditemukan (${session.discoveredUrls.length}) ===`, ...session.discoveredUrls.slice(0, 30));
  }

  const keyCodeSnippets = session.files
    .filter((f) => f.hasTextContent && (f.category === "config" || f.category === "code") && f.size < 20_000)
    .slice(0, 6);
  if (keyCodeSnippets.length > 0) {
    parts.push("", "=== Cuplikan File Kunci ===");
    for (const f of keyCodeSnippets) {
      parts.push(`--- ${f.path} ---`, f.content.slice(0, 1400));
    }
  }

  return parts.join("\n").slice(0, 32_000);
}

function scoreFileForQuery(file: StoredSession["files"][number], tokens: string[]): number {
  let score = 0;
  const pathLower = file.path.toLowerCase();
  const contentLower = file.hasTextContent ? file.content.toLowerCase() : "";
  for (const t of tokens) {
    if (pathLower.includes(t)) score += 12;
    if (file.symbols.some((s) => s.toLowerCase().includes(t))) score += 8;
    if (file.urls.some((u) => u.toLowerCase().includes(t))) score += 6;
    if (contentLower && contentLower.includes(t)) score += 4;
    if (file.dexSummary) {
      if (file.dexSummary.classes.some((c) => c.name.toLowerCase().includes(t))) score += 9;
      if (file.dexSummary.interestingStrings.some((s) => s.toLowerCase().includes(t))) score += 5;
    }
  }
  if (file.category === "manifest") score += 3;
  if (file.category === "code" || file.category === "dex") score += 2;
  return score;
}

function buildSearchContext(session: StoredSession, query: string): string {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/i)
    .filter((t) => t.length >= 2);

  const ranked = session.files
    .map((file) => ({ file, score: scoreFileForQuery(file, tokens) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);

  const parts: string[] = [
    `Artefak: ${session.name} (${session.primaryFormat.label}, ${session.stats.totalFiles} file)`,
  ];

  if (session.manifest) {
    parts.push(
      `Manifest package=${session.manifest.packageName ?? "?"} launcher=${session.manifest.launcherActivities.join(",")} activities=${session.manifest.activities.slice(0, 20).map((a) => a.name).join(",")}`,
    );
  }

  if (session.dexSummaries.length > 0 && tokens.length > 0) {
    const matchingClasses: string[] = [];
    for (const d of session.dexSummaries) {
      for (const c of d.classes) {
        const hitClass = tokens.some((t) => c.name.toLowerCase().includes(t));
        const hitMethods = c.methods.filter((m) => tokens.some((t) => m.name.toLowerCase().includes(t)));
        if (hitClass || hitMethods.length > 0) {
          matchingClasses.push(
            `[${d.fileName}] ${c.name} -> ${c.methods.slice(0, 10).map((m) => m.signature).join("; ")}`,
          );
          if (matchingClasses.length >= 30) break;
        }
      }
    }
    if (matchingClasses.length > 0) {
      parts.push("", "=== Kelas & Metode DEX Relevan ===", ...matchingClasses);
    }
  }

  parts.push("", "=== File Paling Relevan ===");
  for (const { file, score } of ranked) {
    if (score === 0 && parts.length > 10) continue;
    parts.push(`\n--- FILE: ${file.path} (baris: ${file.lineCount}, kategori: ${file.category}) ---`);
    if (file.hasTextContent && file.content) {
      const lines = file.content.split("\n");
      const matchedLineIndices = new Set<number>();
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i].toLowerCase();
        if (tokens.some((t) => l.includes(t))) {
          for (let k = Math.max(0, i - 2); k <= Math.min(lines.length - 1, i + 2); k++) {
            matchedLineIndices.add(k);
          }
          if (matchedLineIndices.size > 70) break;
        }
      }
      if (matchedLineIndices.size > 0) {
        const sortedIdx = [...matchedLineIndices].sort((a, b) => a - b);
        for (const i of sortedIdx) {
          parts.push(`${i + 1}: ${lines[i]}`);
        }
      } else {
        for (let i = 0; i < Math.min(lines.length, 45); i++) {
          parts.push(`${i + 1}: ${lines[i]}`);
        }
      }
    } else if (file.binaryHeader) {
      parts.push(`Biner ${file.binaryHeader.format}; strings: ${file.binaryHeader.extractedStrings.slice(0, 20).join(" | ")}`);
    }
  }

  return parts.join("\n").slice(0, 34_000);
}

const workflowResponseSchema = {
  type: "object",
  properties: {
    appTitle: { type: "string" },
    summary: { type: "string" },
    entryPoint: { type: "string" },
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          stage: { type: "integer" },
          title: { type: "string" },
          role: { type: "string" },
          category: {
            type: "string",
            enum: ["entry", "ui", "logic", "network", "storage", "config", "native", "permission"],
          },
          summary: { type: "string" },
          basis: { type: "string", enum: ["observation", "derivation", "inference"] },
          files: { type: "array", items: { type: "string" } },
          symbols: { type: "array", items: { type: "string" } },
          editableHint: { type: "string" },
        },
        required: [
          "id",
          "stage",
          "title",
          "role",
          "category",
          "summary",
          "basis",
          "files",
          "symbols",
          "editableHint",
        ],
      },
    },
    edges: {
      type: "array",
      items: {
        type: "object",
        properties: {
          from: { type: "string" },
          to: { type: "string" },
          label: { type: "string" },
        },
        required: ["from", "to", "label"],
      },
    },
    modificationGuide: {
      type: "array",
      items: {
        type: "object",
        properties: {
          goal: { type: "string" },
          targetFiles: { type: "array", items: { type: "string" } },
          explanation: { type: "string" },
        },
        required: ["goal", "targetFiles", "explanation"],
      },
    },
    limitations: { type: "array", items: { type: "string" } },
  },
  required: ["appTitle", "summary", "entryPoint", "nodes", "edges", "modificationGuide", "limitations"],
};

const searchResponseSchema = {
  type: "object",
  properties: {
    answer: { type: "string" },
    workflowImpact: { type: "string" },
    matches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          lineStart: { type: "integer" },
          lineEnd: { type: "integer" },
          symbol: { type: "string" },
          basis: { type: "string", enum: ["observation", "derivation", "inference"] },
          reason: { type: "string" },
          howToModify: { type: "string" },
          snippet: { type: "string" },
        },
        required: ["path", "lineStart", "lineEnd", "symbol", "basis", "reason", "howToModify", "snippet"],
      },
    },
    followUpSuggestions: { type: "array", items: { type: "string" } },
    limitations: { type: "array", items: { type: "string" } },
  },
  required: ["answer", "workflowImpact", "matches", "followUpSuggestions", "limitations"],
};

export async function generateAiWorkflow(session: StoredSession): Promise<WorkflowMap> {
  const ai = createGeminiClient();
  const context = buildWorkflowContext(session);

  try {
    const interaction = await ai.interactions.create({
      model: DEFAULT_MODEL,
      store: false,
      system_instruction:
        "Anda adalah analis arsitektur perangkat lunak REA. Susun alur kerja aplikasi berdasarkan bukti file nyata yang diberikan. Gunakan Bahasa Indonesia yang jelas, ringkas, dan akurat. Bedakan observation (fakta langsung dari file), derivation (turunan struktur), dan inference (dugaan beralasan). Jangan pernah mengarang nama file yang tidak ada pada daftar. Susun node dari stage 0 (titik masuk) hingga stage 3 (jaringan/penyimpanan/konfigurasi/native), maksimal 9 node.",
      input: `Analisis artefak berikut dan susun peta alur kerja lengkap beserta panduan bagian kode yang biasanya diubah:\n\n${context}`,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: workflowResponseSchema,
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || "{}") as Omit<
      WorkflowMap,
      "source" | "generatedAt"
    >;

    const validNodeIds = new Set((parsed.nodes ?? []).map((n) => n.id));
    const safeEdges = (parsed.edges ?? []).filter(
      (e) => validNodeIds.has(e.from) && validNodeIds.has(e.to),
    );

    const workflow: WorkflowMap = {
      source: "ai",
      appTitle: parsed.appTitle || session.name,
      summary: parsed.summary || session.workflow.summary,
      entryPoint: parsed.entryPoint || session.workflow.entryPoint,
      nodes: (parsed.nodes ?? []).slice(0, 12).map((n) => ({
        ...n,
        stage: Math.max(0, Math.min(3, n.stage ?? 0)),
        files: (n.files ?? []).filter((f) => session.fileMap.has(f)),
      })),
      edges: safeEdges,
      modificationGuide: (parsed.modificationGuide ?? []).slice(0, 8),
      limitations: [...new Set([...session.limitations, ...(parsed.limitations ?? [])])],
      generatedAt: new Date().toISOString(),
    };

    session.workflow = workflow;
    persistSession(session);
    return workflow;
  } catch (error) {
    const mapped = formatGeminiError(error);
    const err = new Error(mapped.message);
    (err as Error & { status?: number }).status = mapped.status;
    throw err;
  }
}

export async function searchCodeWithAi(
  session: StoredSession,
  query: string,
): Promise<AiSearchResult> {
  const ai = createGeminiClient();
  const context = buildSearchContext(session, query);

  try {
    const interaction = await ai.interactions.create({
      model: DEFAULT_MODEL,
      store: false,
      system_instruction:
        "Anda adalah asisten pencari kode REA untuk membantu pengembang memahami dan memodifikasi aplikasi secara sah. Jawab dalam Bahasa Indonesia yang jelas dan terstruktur. Selalu rujuk path file nyata dan nomor baris yang terlihat pada konteks. Jelaskan bagian mana yang harus diubah untuk mencapai tujuan pengguna serta dampaknya terhadap alur kerja. Jika informasi tidak ditemukan langsung pada bukti, katakan secara jujur pada answer dan limitations.",
      input: `Pertanyaan pengguna: ${query}\n\nBukti kode & metadata dari artefak:\n${context}`,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: searchResponseSchema,
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || "{}") as Omit<
      AiSearchResult,
      "query" | "model"
    >;

    return {
      query,
      answer: parsed.answer || "Tidak ada ringkasan yang dikembalikan.",
      workflowImpact: parsed.workflowImpact || "",
      matches: (parsed.matches ?? []).slice(0, 10).map((m) => ({
        path: m.path,
        lineStart: Math.max(1, m.lineStart || 1),
        lineEnd: Math.max(1, m.lineEnd || m.lineStart || 1),
        symbol: m.symbol || "",
        basis: m.basis || "inference",
        reason: m.reason || "",
        howToModify: m.howToModify || "",
        snippet: m.snippet || "",
      })),
      followUpSuggestions: (parsed.followUpSuggestions ?? []).slice(0, 4),
      limitations: parsed.limitations ?? [],
      model: DEFAULT_MODEL,
    };
  } catch (error) {
    const mapped = formatGeminiError(error);
    const err = new Error(mapped.message);
    (err as Error & { status?: number }).status = mapped.status;
    throw err;
  }
}

const networkCallChainSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    callChains: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          uiLayer: { type: "array", items: { type: "string" } },
          dataLayer: { type: "array", items: { type: "string" } },
          networkLayer: { type: "array", items: { type: "string" } },
          endpoints: { type: "array", items: { type: "string" } },
          basis: { type: "string", enum: ["observation", "derivation", "inference"] },
          explanation: { type: "string" },
          files: { type: "array", items: { type: "string" } },
        },
        required: [
          "id",
          "title",
          "uiLayer",
          "dataLayer",
          "networkLayer",
          "endpoints",
          "basis",
          "explanation",
          "files",
        ],
      },
    },
  },
  required: ["summary", "callChains"],
};

export async function generateAiNetworkAnalysis(
  session: StoredSession,
): Promise<StaticNetworkProfile> {
  const ai = createGeminiClient();
  const lines: string[] = [
    `Artefak: ${session.name} (${session.primaryFormat.label})`,
    `Library jaringan terdeteksi: ${session.network.libraries.map((l) => `${l.name} (${l.evidenceCount} bukti)`).join(", ") || "tidak ada"}`,
    `Endpoint statis (${session.network.endpoints.length}): ${session.network.endpoints.slice(0, 40).map((e) => `${e.methodHint ?? "?"} ${e.url} [${e.sourceFile}]`).join(" | ")}`,
  ];

  if (session.manifest) {
    lines.push(
      `Manifest Launcher: ${session.manifest.launcherActivities.join(", ")}`,
      `Activities: ${session.manifest.activities.slice(0, 20).map((a) => a.name).join(", ")}`,
      `Services: ${session.manifest.services.slice(0, 12).map((s) => s.name).join(", ")}`,
    );
  }

  if (session.dexSummaries.length > 0) {
    lines.push("", "=== Kelas DEX Relevan ===");
    for (const d of session.dexSummaries.slice(0, 3)) {
      const relevant = d.classes
        .filter((c) =>
          /(?:activity|fragment|screen|repo|viewmodel|service|api|http|client|retrofit|okhttp|network|socket|login|auth|user)/i.test(
            c.name,
          ),
        )
        .slice(0, 45);
      for (const c of relevant) {
        lines.push(
          `${d.fileName}: ${c.name} -> ${c.methods.slice(0, 6).map((m) => m.name).join(", ")}`,
        );
      }
    }
  } else {
    lines.push("", "=== Cuplikan File Jaringan / Layanan ===");
    const relevant = session.files
      .filter((f) => f.urls.length > 0 || /(?:api|service|client|fetch|http|repo)/i.test(f.path))
      .slice(0, 8);
    for (const f of relevant) {
      lines.push(`--- ${f.path} ---`, f.content.slice(0, 1200));
    }
  }

  if (session.dynamicCapture && session.dynamicCapture.requests.length > 0) {
    lines.push(
      "",
      `=== Rekaman Trafik Dinamis (${session.dynamicCapture.fileName}, ${session.dynamicCapture.totalRequests} req) ===`,
      ...session.dynamicCapture.requests
        .slice(0, 25)
        .map((r) => `${r.method} ${r.url} -> ${r.status}`),
    );
  }

  try {
    const interaction = await ai.interactions.create({
      model: DEFAULT_MODEL,
      store: false,
      system_instruction:
        "Anda adalah analis arsitektur jaringan REA. Lacak alur komunikasi ke server dari UI/tombol -> layer data/repository/viewmodel -> klien jaringan/request -> endpoint API. Gunakan Bahasa Indonesia yang jelas. Jangan mengarang nama file yang tidak ada dalam daftar. Bedakan observation, derivation, dan inference secara jujur.",
      input: `Berdasarkan bukti statis dan rekaman dinamis (jika ada), susun ringkasan serta hingga 6 alur pemanggilan server (callChains):\n\n${lines.join("\n").slice(0, 32_000)}`,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: networkCallChainSchema,
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || "{}") as {
      summary?: string;
      callChains?: CallChainFlow[];
    };

    const nextProfile: StaticNetworkProfile = {
      ...session.network,
      source: "ai",
      summary: parsed.summary || session.network.summary,
      callChains: (parsed.callChains ?? []).slice(0, 8).map((c, idx) => ({
        ...c,
        id: c.id || `ai-chain-${idx}`,
        files: (c.files ?? []).filter((f) => session.fileMap.has(f)),
      })),
    };
    session.network = nextProfile;
    persistSession(session);
    return nextProfile;
  } catch (error) {
    const mapped = formatGeminiError(error);
    const err = new Error(mapped.message);
    (err as Error & { status?: number }).status = mapped.status;
    throw err;
  }
}

const reaExplanationSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    keyFindings: { type: "array", items: { type: "string" } },
    workflowOverview: { type: "string" },
    networkFindings: { type: "array", items: { type: "string" } },
    modificationSuggestions: { type: "array", items: { type: "string" } },
    limitations: { type: "array", items: { type: "string" } },
  },
  required: [
    "summary",
    "keyFindings",
    "workflowOverview",
    "networkFindings",
    "modificationSuggestions",
    "limitations",
  ],
};

export async function explainReaJsonWithAi(
  rawJsonText: string,
  sourceLabel: string,
): Promise<GitHubReaExplanation> {
  const ai = createGeminiClient();
  const clipped = rawJsonText.slice(0, 60_000);

  try {
    const interaction = await ai.interactions.create({
      model: DEFAULT_MODEL,
      store: false,
      system_instruction:
        "Anda adalah analis arsitektur REA. Jelaskan hasil JSON keluaran REA CLI (termasuk hasil Apktool, dekompilasi Java JADX, library jaringan, URL/endpoint, dan nativeLibs readelf jika ada) dalam Bahasa Indonesia yang jelas, ringkas, dan mudah dipahami non-developer maupun developer. Pisahkan fakta yang terlihat langsung di JSON dari dugaan/kesimpulan, dan jangan mengarang temuan yang tidak ada.",
      input: `Sumber hasil: ${sourceLabel}\n\nIsi JSON hasil analisis REA:\n${clipped}`,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: reaExplanationSchema,
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || "{}") as Omit<
      GitHubReaExplanation,
      "sourceLabel" | "model"
    >;

    return {
      sourceLabel,
      summary: parsed.summary || "Tidak ada ringkasan yang dihasilkan.",
      keyFindings: Array.isArray(parsed.keyFindings) ? parsed.keyFindings.slice(0, 12) : [],
      workflowOverview: parsed.workflowOverview || "",
      networkFindings: Array.isArray(parsed.networkFindings)
        ? parsed.networkFindings.slice(0, 12)
        : [],
      modificationSuggestions: Array.isArray(parsed.modificationSuggestions)
        ? parsed.modificationSuggestions.slice(0, 10)
        : [],
      limitations: Array.isArray(parsed.limitations) ? parsed.limitations.slice(0, 10) : [],
      model: DEFAULT_MODEL,
    };
  } catch (error) {
    const mapped = formatGeminiError(error);
    const err = new Error(mapped.message);
    (err as Error & { status?: number }).status = mapped.status;
    throw err;
  }
}

const clonePlanResponseSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    architectureSteps: { type: "array", items: { type: "string" } },
    moduleNotes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          module: { type: "string" },
          purpose: { type: "string" },
          sourceEvidence: { type: "string" },
        },
        required: ["module", "purpose", "sourceEvidence"],
      },
    },
    permissionsReview: { type: "array", items: { type: "string" } },
    caveats: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "architectureSteps", "moduleNotes", "permissionsReview", "caveats"],
};

export async function generateAiClonePlan(
  session: StoredSession,
  options: CloneProjectOptions,
): Promise<CloneBlueprintAiPlan> {
  const ai = createGeminiClient();
  const context = buildWorkflowContext(session);
  const screenList = (session.simulator?.screens ?? [])
    .slice(0, 12)
    .map((s) => `- ${s.title} (${s.activityName})${s.layoutFile ? ` | layout: ${s.layoutFile}` : ""}`)
    .join("\n");

  const prompt = [
    "Susun rencana rekonstruksi bersih (clean-room Android Studio Kotlin project) dalam Bahasa Indonesia untuk identitas proyek baru berikut:",
    `- Nama aplikasi baru: ${options.appName}`,
    `- Package name baru: ${options.packageName}`,
    `- Versi: ${options.versionName} (${options.versionCode}), SDK ${options.minSdk}-${options.targetSdk}`,
    "",
    "Layar hasil rekonstruksi:",
    screenList || "- MainActivity",
    "",
    "Bukti analisis statis artefak sumber:",
    context,
  ].join("\n");

  try {
    const interaction = await ai.interactions.create({
      model: DEFAULT_MODEL,
      store: false,
      system_instruction:
        "Anda adalah arsitek Android senior di REA Studio. Berikan panduan rekonstruksi bersih (clean-room) untuk membangun ulang struktur aplikasi sebagai proyek Kotlin Android Studio baru berdasarkan bukti statis. Gunakan Bahasa Indonesia yang ringkas dan jelas. Jangan pernah menyarankan pembobolan lisensi, DRM, SSL pinning, bypass autentikasi, atau penandatanganan ulang biner pihak ketiga. Selalu dasarkan sourceEvidence pada file atau data yang benar-benar ada.",
      input: prompt,
      generation_config: { thinking_level: "low" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: clonePlanResponseSchema,
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || "{}") as Omit<
      CloneBlueprintAiPlan,
      "generatedAt" | "model"
    >;

    const plan: CloneBlueprintAiPlan = {
      summary: parsed.summary || "Rencana rekonstruksi bersih siap digunakan sebagai panduan implementasi di Android Studio.",
      architectureSteps: Array.isArray(parsed.architectureSteps)
        ? parsed.architectureSteps.slice(0, 10)
        : [],
      moduleNotes: Array.isArray(parsed.moduleNotes) ? parsed.moduleNotes.slice(0, 10) : [],
      permissionsReview: Array.isArray(parsed.permissionsReview)
        ? parsed.permissionsReview.slice(0, 10)
        : [],
      caveats: Array.isArray(parsed.caveats) ? parsed.caveats.slice(0, 10) : [],
      generatedAt: new Date().toISOString(),
      model: DEFAULT_MODEL,
    };

    session.clonePlan = plan;
    persistSession(session);
    return plan;
  } catch (error) {
    const mapped = formatGeminiError(error);
    const err = new Error(mapped.message);
    (err as Error & { status?: number }).status = mapped.status;
    throw err;
  }
}
