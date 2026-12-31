import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configure, Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";
import type {
  AnalysisStats,
  BinaryHeaderSummary,
  CloneBlueprintAiPlan,
  DetectedFormat,
  DexSummary,
  DynamicCaptureReport,
  FileCategory,
  FileEntryDetail,
  FileEntryMeta,
  ManifestSummary,
  NativeToolInspection,
  SessionSummary,
  SimulatorModel,
  StaticNetworkProfile,
  TextSearchResult,
  WorkflowEdge,
  WorkflowMap,
  WorkflowNode,
} from "../shared/types.js";
import { decodeBinaryAxml, isBinaryAxml, parsePlainXmlManifest } from "./axml.js";
import { detectFormat, inspectBinaryHeader } from "./binary.js";
import { isDexFile, parseDex, renderDexOutline } from "./dex.js";
import { inspectElfWithSystemTools, isElfBytes } from "./nativeTools.js";
import { buildStaticNetworkProfile } from "./networkAnalyzer.js";
import { buildSimulatorModel } from "./simulatorBuilder.js";

configure({ useWebWorkers: false });

const MAX_SESSIONS = 12;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ARCHIVE_ENTRIES = 2500;
const MAX_SINGLE_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_EXTRACTED_BYTES = 200 * 1024 * 1024;
const MAX_TEXT_PREVIEW_CHARS = 180_000;
const MAX_PERSISTED_SESSION_CHARS = 60 * 1024 * 1024;
const SESSION_STORE_DIR = join(tmpdir(), "rea-studio-sessions");
const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StoredFile extends FileEntryMeta {
  content: string;
  binaryHeader?: BinaryHeaderSummary;
  nativeInspection?: NativeToolInspection;
  manifest?: ManifestSummary;
  dexSummary?: DexSummary;
}

export interface StoredSession {
  sessionId: string;
  name: string;
  uploadMode: "archive" | "folder" | "files" | "single";
  primaryFormat: DetectedFormat;
  createdAt: number;
  createdAtIso: string;
  sha256: string;
  stats: AnalysisStats;
  manifest: ManifestSummary | null;
  dexSummaries: DexSummary[];
  discoveredUrls: string[];
  files: StoredFile[];
  fileMap: Map<string, StoredFile>;
  workflow: WorkflowMap;
  network: StaticNetworkProfile;
  dynamicCapture: DynamicCaptureReport | null;
  simulator: SimulatorModel;
  clonePlan?: CloneBlueprintAiPlan | null;
  limitations: string[];
}

const sessions = new Map<string, StoredSession>();
let storeLoaded = false;

function ensureStoreDir(): void {
  if (!existsSync(SESSION_STORE_DIR)) {
    mkdirSync(SESSION_STORE_DIR, { recursive: true, mode: 0o700 });
  }
}

function sessionFilePath(sessionId: string): string | null {
  if (!SESSION_ID_PATTERN.test(sessionId)) return null;
  return join(SESSION_STORE_DIR, `${sessionId}.json`);
}

function removeSessionFile(sessionId: string): void {
  const filePath = sessionFilePath(sessionId);
  if (!filePath) return;
  try {
    if (existsSync(filePath)) unlinkSync(filePath);
  } catch {
    return;
  }
}

export function persistSession(session: StoredSession): void {
  const filePath = sessionFilePath(session.sessionId);
  if (!filePath) return;
  try {
    ensureStoreDir();
    const { fileMap: _unused, ...serializable } = session;
    const raw = JSON.stringify(serializable);
    if (raw.length > MAX_PERSISTED_SESSION_CHARS) return;
    const tempPath = `${filePath}.${randomUUID()}.tmp`;
    writeFileSync(tempPath, raw, { encoding: "utf8", mode: 0o600 });
    renameSync(tempPath, filePath);
  } catch {
    return;
  }
}

function hydrateSessionFromDisk(sessionId: string): StoredSession | undefined {
  const filePath = sessionFilePath(sessionId);
  if (!filePath || !existsSync(filePath)) return undefined;
  try {
    const raw = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Omit<StoredSession, "fileMap">;
    if (!parsed || typeof parsed.sessionId !== "string" || !Array.isArray(parsed.files)) {
      removeSessionFile(sessionId);
      return undefined;
    }
    if (Date.now() - Number(parsed.createdAt ?? 0) > SESSION_TTL_MS) {
      removeSessionFile(sessionId);
      return undefined;
    }
    const fileMap = new Map<string, StoredFile>();
    for (const f of parsed.files) {
      fileMap.set(f.path, f);
    }
    const hydrated: StoredSession = {
      ...parsed,
      fileMap,
      dynamicCapture: parsed.dynamicCapture ?? null,
    };
    sessions.set(hydrated.sessionId, hydrated);
    return hydrated;
  } catch {
    removeSessionFile(sessionId);
    return undefined;
  }
}

function loadStoredSessionsOnce(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    if (!existsSync(SESSION_STORE_DIR)) return;
    for (const entry of readdirSync(SESSION_STORE_DIR)) {
      if (!entry.endsWith(".json")) continue;
      const id = entry.slice(0, -5);
      if (!SESSION_ID_PATTERN.test(id) || sessions.has(id)) continue;
      hydrateSessionFromDisk(id);
    }
  } catch {
    return;
  }
}

function pruneSessions(): void {
  loadStoredSessionsOnce();
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.createdAt > SESSION_TTL_MS) {
      sessions.delete(id);
      removeSessionFile(id);
    }
  }
  while (sessions.size > MAX_SESSIONS) {
    let oldestId: string | null = null;
    let oldestTime = Infinity;
    for (const [id, session] of sessions) {
      if (session.createdAt < oldestTime) {
        oldestTime = session.createdAt;
        oldestId = id;
      }
    }
    if (oldestId) {
      sessions.delete(oldestId);
      removeSessionFile(oldestId);
    } else {
      break;
    }
  }
}

export function normalizeSafePath(rawPath: string): string {
  const replaced = rawPath
    .replaceAll("\0", "")
    .replaceAll("\\", "/")
    .replace(/^[a-zA-Z]:/, "");
  const parts: string[] = [];
  for (const seg of replaced.split("/")) {
    const trimmed = seg.trim();
    if (!trimmed || trimmed === "." || trimmed === "..") continue;
    parts.push(trimmed);
  }
  return parts.join("/") || "file";
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function extensionOf(path: string): string {
  const base = path.split("/").pop() ?? path;
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : "";
}

function directoryOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx >= 0 ? path.slice(0, idx) : "";
}

function baseNameOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx >= 0 ? path.slice(idx + 1) : path;
}

const TEXT_EXTENSIONS = new Set([
  "java",
  "kt",
  "kts",
  "smali",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "mts",
  "cts",
  "json",
  "xml",
  "html",
  "htm",
  "css",
  "scss",
  "sass",
  "less",
  "md",
  "txt",
  "py",
  "go",
  "rs",
  "c",
  "cpp",
  "cc",
  "h",
  "hpp",
  "cs",
  "dart",
  "swift",
  "m",
  "mm",
  "rb",
  "php",
  "sql",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "bat",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "properties",
  "gradle",
  "pro",
  "env",
  "example",
  "svg",
  "csv",
  "graphql",
  "proto",
  "mf",
  "sf",
  "aidl",
  "vue",
  "svelte",
]);

function looksLikeText(path: string, bytes: Uint8Array): boolean {
  const ext = extensionOf(path);
  const base = baseNameOf(path).toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) return true;
  if (["makefile", "dockerfile", "license", "readme", "procfile", "gemfile"].includes(base)) {
    return true;
  }
  if (bytes.length === 0) return true;
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
  let suspicious = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 0) return false;
    if (b < 0x09 || (b > 0x0d && b < 0x20)) suspicious++;
  }
  return suspicious / sample.length < 0.05;
}

function classifyCategory(path: string, ext: string, kind: string): FileCategory {
  const lower = path.toLowerCase();
  const base = baseNameOf(lower);
  if (base === "androidmanifest.xml" || kind === "axml") return "manifest";
  if (ext === "dex" || kind === "dex") return "dex";
  if (ext === "so" || ext === "dll" || ext === "dylib" || kind === "elf" || kind === "pe" || kind === "macho" || kind === "wasm") {
    return "native";
  }
  if (
    ["java", "kt", "kts", "smali", "js", "jsx", "mjs", "cjs", "ts", "tsx", "py", "go", "rs", "c", "cpp", "h", "hpp", "cs", "dart", "swift", "m", "php", "rb", "vue", "svelte", "html", "css", "scss"].includes(
      ext,
    )
  ) {
    return "code";
  }
  if (
    ["json", "yaml", "yml", "toml", "ini", "cfg", "properties", "gradle", "pro", "env", "example", "mf", "sf"].includes(
      ext,
    ) ||
    base.includes("config") ||
    base === "package.json"
  ) {
    return "config";
  }
  if (lower.startsWith("res/") || ext === "xml" || ext === "arsc") return "resource";
  if (
    lower.startsWith("assets/") ||
    ["png", "jpg", "jpeg", "webp", "gif", "svg", "ico", "ttf", "otf", "mp3", "mp4", "wav", "ogg", "woff", "woff2"].includes(
      ext,
    )
  ) {
    return "asset";
  }
  if (["zip", "apk", "aab", "aar", "jar", "war", "tar", "gz", "7z"].includes(ext)) {
    return "archive";
  }
  return "other";
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]{4,180}/g) ?? [];
  return [...new Set(matches.map((u) => u.replace(/[),.;'"]+$/, "")))].slice(0, 60);
}

function extractCodeMetadata(ext: string, text: string): { symbols: string[]; imports: string[] } {
  const symbols = new Set<string>();
  const imports = new Set<string>();

  if (["ts", "tsx", "js", "jsx", "mjs", "cjs", "vue", "svelte"].includes(ext)) {
    for (const m of text.matchAll(/\b(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)) {
      symbols.add(`fn ${m[1]}`);
    }
    for (const m of text.matchAll(/\b(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/g)) {
      symbols.add(`class ${m[1]}`);
    }
    for (const m of text.matchAll(/\bexport\s+(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=/g)) {
      symbols.add(`const ${m[1]}`);
    }
    for (const m of text.matchAll(/import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g)) {
      imports.add(m[1]);
    }
    for (const m of text.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      imports.add(m[1]);
    }
  } else if (["java", "kt", "kts", "cs", "dart", "swift"].includes(ext)) {
    for (const m of text.matchAll(/\b(?:class|interface|object|enum|struct)\s+([A-Za-z_][\w]*)/g)) {
      symbols.add(`class ${m[1]}`);
    }
    for (const m of text.matchAll(/\b(?:fun|func)\s+([A-Za-z_][\w]*)\s*\(/g)) {
      symbols.add(`fn ${m[1]}`);
    }
    for (const m of text.matchAll(/^import\s+([\w.*]+);?/gm)) {
      imports.add(m[1]);
    }
  } else if (ext === "smali") {
    for (const m of text.matchAll(/^\.class\s+.*?(L[^;\s]+;)/gm)) {
      symbols.add(m[1]);
    }
    for (const m of text.matchAll(/^\.method\s+.*?([^\s(]+\([^)]*\)[^\s]*)/gm)) {
      symbols.add(m[1]);
    }
  } else if (ext === "py") {
    for (const m of text.matchAll(/^(?:class|def|async\s+def)\s+([A-Za-z_][\w]*)/gm)) {
      symbols.add(m[1]);
    }
    for (const m of text.matchAll(/^(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)) {
      imports.add(m[1] || m[2]);
    }
  } else if (ext === "go") {
    for (const m of text.matchAll(/^func\s+(?:\([^)]*\)\s+)?([A-Za-z_][\w]*)/gm)) {
      symbols.add(`fn ${m[1]}`);
    }
    for (const m of text.matchAll(/^type\s+([A-Za-z_][\w]*)\s+(?:struct|interface)/gm)) {
      symbols.add(`type ${m[1]}`);
    }
  }

  return {
    symbols: [...symbols].slice(0, 60),
    imports: [...imports].slice(0, 50),
  };
}

function processSingleEntry(
  rawPath: string,
  bytes: Uint8Array,
  compressedSize?: number,
): StoredFile {
  const path = normalizeSafePath(rawPath);
  const name = baseNameOf(path);
  const directory = directoryOf(path);
  const ext = extensionOf(path);
  const format = detectFormat(name, bytes);
  const category = classifyCategory(path, ext, format.kind);
  const digest = bytes.length <= MAX_SINGLE_ENTRY_BYTES ? sha256Hex(bytes) : undefined;
  const isManifestFile = name.toLowerCase() === "androidmanifest.xml";

  let manifest: ManifestSummary | undefined;
  let dexSummary: DexSummary | undefined;
  let binaryHeader: BinaryHeaderSummary | undefined;
  let content = "";
  let hasTextContent = false;
  let truncated = false;
  let symbols: string[] = [];
  let imports: string[] = [];
  let urls: string[] = [];

  if (isManifestFile && isBinaryAxml(bytes)) {
    manifest = decodeBinaryAxml(bytes);
    content = manifest.decodedXml;
    hasTextContent = true;
    symbols = [
      ...manifest.launcherActivities.map((a) => `launcher ${a}`),
      ...manifest.activities.slice(0, 20).map((a) => `activity ${a.name}`),
      ...manifest.services.slice(0, 10).map((s) => `service ${s.name}`),
    ];
  } else if (ext === "xml" && isBinaryAxml(bytes)) {
    try {
      const decoded = decodeBinaryAxml(bytes).decodedXml;
      content =
        decoded.length > MAX_TEXT_PREVIEW_CHARS
          ? decoded.slice(0, MAX_TEXT_PREVIEW_CHARS)
          : decoded;
      truncated = decoded.length > MAX_TEXT_PREVIEW_CHARS;
      hasTextContent = content.length > 0;
      urls = extractUrls(content);
    } catch {
      binaryHeader = inspectBinaryHeader(name, bytes);
    }
  } else if (isDexFile(bytes)) {
    dexSummary = parseDex(path, bytes);
    content = renderDexOutline(dexSummary);
    hasTextContent = true;
    truncated = dexSummary.classesTruncated;
    symbols = dexSummary.classes.slice(0, 40).map((c) => c.name);
    urls = dexSummary.urls;
  } else if (looksLikeText(path, bytes)) {
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const full = decoder.decode(bytes);
    if (full.length > MAX_TEXT_PREVIEW_CHARS) {
      content = full.slice(0, MAX_TEXT_PREVIEW_CHARS);
      truncated = true;
    } else {
      content = full;
    }
    hasTextContent = true;
    if (isManifestFile) {
      manifest = parsePlainXmlManifest(content);
    }
    const meta = extractCodeMetadata(ext, content);
    symbols = meta.symbols;
    imports = meta.imports;
    urls = extractUrls(content);
  } else {
    binaryHeader = inspectBinaryHeader(name, bytes);
    urls = binaryHeader.extractedStrings
      .filter((s) => /^https?:\/\//i.test(s))
      .slice(0, 30);
    symbols = binaryHeader.extractedStrings.slice(0, 25);
  }

  const lineCount = hasTextContent && content.length > 0 ? content.split("\n").length : 0;

  return {
    id: randomUUID(),
    path,
    name,
    directory,
    extension: ext,
    category,
    size: bytes.length,
    compressedSize,
    sha256: digest,
    hasTextContent,
    truncated,
    lineCount,
    detectedKind: format.label,
    symbols,
    imports,
    urls,
    content,
    binaryHeader,
    manifest,
    dexSummary,
  };
}

function buildDeterministicWorkflow(
  name: string,
  manifest: ManifestSummary | null,
  dexSummaries: DexSummary[],
  files: StoredFile[],
  discoveredUrls: string[],
  limitations: string[],
): WorkflowMap {
  const nodes: WorkflowNode[] = [];
  const edges: WorkflowEdge[] = [];

  const appTitle = manifest?.packageName ?? name;
  let entryPoint = "Belum terdeteksi secara eksplisit";

  if (manifest) {
    entryPoint =
      manifest.launcherActivities[0] ??
      manifest.applicationName ??
      manifest.activities[0]?.name ??
      "AndroidManifest.xml";

    nodes.push({
      id: "entry-manifest",
      stage: 0,
      title: manifest.packageName ?? "AndroidManifest",
      role: "Titik Masuk & Konfigurasi APK",
      category: "entry",
      summary: `Versi ${manifest.versionName ?? "-"} (SDK ${manifest.minSdkVersion ?? "?"}–${manifest.targetSdkVersion ?? "?"}), ${manifest.activities.length} Activity, ${manifest.services.length} Service, ${manifest.permissions.length} izin.`,
      basis: "observation",
      files: files.filter((f) => f.category === "manifest").map((f) => f.path).slice(0, 3),
      symbols: manifest.launcherActivities.slice(0, 4),
      editableHint: "Ubah nama paket, versi, izin, exported flag, atau launcher Activity di AndroidManifest.xml.",
    });

    if (manifest.activities.length > 0) {
      nodes.push({
        id: "ui-activities",
        stage: 1,
        title: `Layar UI (${manifest.activities.length} Activity)`,
        role: "Antarmuka Pengguna",
        category: "ui",
        summary: `Launcher utama: ${manifest.launcherActivities[0] ?? manifest.activities[0].name}.`,
        basis: "observation",
        files: files
          .filter((f) => f.path.startsWith("res/layout/") || f.category === "manifest")
          .map((f) => f.path)
          .slice(0, 8),
        symbols: manifest.activities.slice(0, 8).map((a) => a.name.split(".").pop() ?? a.name),
        editableHint: "Layout XML di res/layout/ mengatur tampilan layar; kelas Activity ada di classes.dex atau smali/source.",
      });
      edges.push({ from: "entry-manifest", to: "ui-activities", label: "meluncurkan" });
    }

    if (manifest.services.length > 0 || manifest.receivers.length > 0) {
      nodes.push({
        id: "bg-components",
        stage: 2,
        title: "Komponen Latar Belakang",
        role: `${manifest.services.length} Service · ${manifest.receivers.length} Receiver`,
        category: "logic",
        summary: "Menangani proses latar belakang, notifikasi, broadcast intent, atau sinkronisasi.",
        basis: "observation",
        files: files.filter((f) => f.category === "manifest").map((f) => f.path).slice(0, 2),
        symbols: [
          ...manifest.services.slice(0, 5).map((s) => s.name.split(".").pop() ?? s.name),
          ...manifest.receivers.slice(0, 5).map((r) => r.name.split(".").pop() ?? r.name),
        ],
        editableHint: "Periksa pendaftaran Service/Receiver di manifest lalu cari kelasnya di penjelajah DEX/kode.",
      });
      edges.push({ from: "entry-manifest", to: "bg-components", label: "mendaftarkan" });
    }

    if (manifest.permissions.length > 0) {
      nodes.push({
        id: "perm-layer",
        stage: 3,
        title: `Izin Sistem (${manifest.permissions.length})`,
        role: "Akses Perangkat & Jaringan",
        category: "permission",
        summary: manifest.permissions
          .slice(0, 6)
          .map((p) => p.replace("android.permission.", ""))
          .join(", "),
        basis: "observation",
        files: files.filter((f) => f.category === "manifest").map((f) => f.path).slice(0, 2),
        symbols: manifest.permissions.slice(0, 8),
        editableHint: "Penambahan/pengurangan izin aplikasi diatur di elemen uses-permission AndroidManifest.xml.",
      });
      edges.push({ from: "entry-manifest", to: "perm-layer", label: "meminta izin" });
    }
  } else {
    const entryCandidate = files.find((f) =>
      /^(?:index|main|app|server)\.(?:tsx?|jsx?|mjs|py|go|kt|java|html)$/i.test(f.name) ||
      f.name.toLowerCase() === "package.json",
    );
    if (entryCandidate) {
      entryPoint = entryCandidate.path;
      nodes.push({
        id: "entry-code",
        stage: 0,
        title: entryCandidate.name,
        role: "Titik Masuk Proyek",
        category: "entry",
        summary: `File awal proyek (${entryCandidate.lineCount} baris, ${entryCandidate.symbols.length} simbol terdeteksi).`,
        basis: "derivation",
        files: [entryCandidate.path],
        symbols: entryCandidate.symbols.slice(0, 8),
        editableHint: "Mulai penelusuran alur eksekusi dari file ini dan ikuti import utamanya.",
      });
    }
  }

  if (dexSummaries.length > 0) {
    const topPackages = dexSummaries
      .flatMap((d) => d.packages)
      .sort((a, b) => b.classCount - a.classCount)
      .slice(0, 6);
    const dexId = "dex-logic";
    nodes.push({
      id: dexId,
      stage: manifest ? 2 : 1,
      title: `Bytecode DEX (${dexSummaries.reduce((acc, d) => acc + d.classCount, 0).toLocaleString("id-ID")} kelas)`,
      role: "Logika Inti Aplikasi",
      category: "logic",
      summary:
        topPackages.length > 0
          ? `Paket terbesar: ${topPackages.slice(0, 4).map((p) => p.packageName).join(", ")}.`
          : "Berisi definisi kelas, field, dan metode aplikasi Android.",
      basis: "observation",
      files: dexSummaries.map((d) => d.fileName),
      symbols: topPackages.map((p) => `${p.packageName} (${p.classCount} kelas)`),
      editableHint: "Buka file classes*.dex di Inspektor untuk menelusuri kelas & metode per paket, atau gunakan tab Cari Kode (AI).",
    });
    if (nodes.some((n) => n.id === "ui-activities")) {
      edges.push({ from: "ui-activities", to: dexId, label: "menjalankan" });
    } else if (nodes.some((n) => n.id === "entry-manifest")) {
      edges.push({ from: "entry-manifest", to: dexId, label: "memuat" });
    }
  } else {
    const codeFiles = files.filter((f) => f.category === "code");
    if (codeFiles.length > 0) {
      const uiFiles = codeFiles.filter((f) =>
        /(?:component|page|screen|view|ui|layout|\.tsx|\.jsx|\.vue|\.svelte|\.html|\.css)/i.test(f.path),
      );
      const logicFiles = codeFiles.filter((f) => !uiFiles.includes(f));

      if (uiFiles.length > 0) {
        nodes.push({
          id: "ui-layer",
          stage: 1,
          title: `Modul Antarmuka (${uiFiles.length} file)`,
          role: "Komponen & Tampilan",
          category: "ui",
          summary: uiFiles.slice(0, 4).map((f) => f.name).join(", "),
          basis: "derivation",
          files: uiFiles.slice(0, 10).map((f) => f.path),
          symbols: uiFiles.flatMap((f) => f.symbols).slice(0, 8),
          editableHint: "Ubah teks, layout, tema warna, atau interaksi tombol di file komponen ini.",
        });
        if (nodes.some((n) => n.id === "entry-code")) {
          edges.push({ from: "entry-code", to: "ui-layer", label: "merender" });
        }
      }

      if (logicFiles.length > 0) {
        nodes.push({
          id: "core-logic",
          stage: 2,
          title: `Logika & Layanan (${logicFiles.length} file)`,
          role: "Proses Inti & Utilitas",
          category: "logic",
          summary: logicFiles.slice(0, 4).map((f) => f.name).join(", "),
          basis: "derivation",
          files: logicFiles.slice(0, 10).map((f) => f.path),
          symbols: logicFiles.flatMap((f) => f.symbols).slice(0, 8),
          editableHint: "Modifikasi aturan bisnis, validasi, state, atau parser pada file-file ini.",
        });
        const parent = nodes.some((n) => n.id === "ui-layer")
          ? "ui-layer"
          : nodes.some((n) => n.id === "entry-code")
            ? "entry-code"
            : null;
        if (parent) {
          edges.push({ from: parent, to: "core-logic", label: "memanggil" });
        }
      }
    }
  }

  const nativeFiles = files.filter((f) => f.category === "native");
  if (nativeFiles.length > 0) {
    nodes.push({
      id: "native-libs",
      stage: 3,
      title: `Library Native (${nativeFiles.length} file)`,
      role: "Kode C/C++ / Biner Native",
      category: "native",
      summary: nativeFiles.slice(0, 4).map((f) => f.path).join(", "),
      basis: "observation",
      files: nativeFiles.slice(0, 10).map((f) => f.path),
      symbols: nativeFiles.map((f) => f.name).slice(0, 6),
      editableHint: "Buka file native di Inspektor untuk melihat arsitektur (ARM64/x86_64), magic header, dan string terbaca.",
    });
    const sourceNode = nodes.find((n) => n.id === "dex-logic" || n.id === "core-logic");
    if (sourceNode) {
      edges.push({ from: sourceNode.id, to: "native-libs", label: "memanggil JNI/native" });
    }
  }

  if (discoveredUrls.length > 0) {
    nodes.push({
      id: "network-layer",
      stage: 3,
      title: `Endpoint Jaringan (${discoveredUrls.length})`,
      role: "Integrasi API & Eksternal",
      category: "network",
      summary: discoveredUrls.slice(0, 3).join(" · "),
      basis: "observation",
      files: files.filter((f) => f.urls.length > 0).map((f) => f.path).slice(0, 8),
      symbols: discoveredUrls.slice(0, 8),
      editableHint: "Gunakan pencarian teks atau AI untuk melacak file mana yang mendefinisikan base URL / API.",
    });
    const sourceNode = nodes.find((n) => n.id === "dex-logic" || n.id === "core-logic" || n.id === "entry-code");
    if (sourceNode) {
      edges.push({ from: sourceNode.id, to: "network-layer", label: "mengakses" });
    }
  }

  const configFiles = files.filter((f) => f.category === "config");
  if (configFiles.length > 0) {
    nodes.push({
      id: "config-layer",
      stage: manifest ? 3 : 2,
      title: `Konfigurasi (${configFiles.length} file)`,
      role: "Pengaturan & Dependensi",
      category: "config",
      summary: configFiles.slice(0, 4).map((f) => f.name).join(", "),
      basis: "observation",
      files: configFiles.slice(0, 8).map((f) => f.path),
      symbols: configFiles.slice(0, 6).map((f) => f.name),
      editableHint: "Periksa file konfigurasi seperti JSON, Gradle, Properties, atau YAML sebelum mengubah perilaku build.",
    });
  }

  return {
    source: "deterministic",
    appTitle,
    summary: manifest
      ? `Pemetaan awal dari AndroidManifest.xml (${manifest.activities.length} Activity, ${manifest.permissions.length} izin) dan ${dexSummaries.length} file DEX (${files.length} total file). Klik "Analisis Alur dengan AI" untuk menyusun alur kerja fitur lebih mendalam.`
      : `Pemetaan awal dari struktur ${files.length} file yang diunggah (${discoveredUrls.length} URL ditemukan). Klik "Analisis Alur dengan AI" untuk pemetaan alur kerja & panduan modifikasi yang lebih lengkap.`,
    entryPoint,
    nodes,
    edges,
    modificationGuide: [],
    limitations,
    generatedAt: new Date().toISOString(),
  };
}

export async function analyzeUploadedInputs(
  inputs: Array<{ relativePath: string; buffer: Buffer }>,
  uploadMode: "archive" | "folder" | "files" | "single",
): Promise<StoredSession> {
  pruneSessions();

  if (inputs.length === 0) {
    throw new Error("Tidak ada file yang diunggah.");
  }

  const limitations: string[] = [];
  const extractedFiles: StoredFile[] = [];
  const elfCandidates: Array<{ file: StoredFile; bytes: Uint8Array }> = [];
  const imageAssets = new Map<string, string>();
  let imageAssetsBytes = 0;
  const MAX_ELF_INSPECTIONS = 6;
  const MAX_IMAGE_ASSETS = 48;
  const MAX_SINGLE_IMAGE_BYTES = 220 * 1024;
  const MAX_TOTAL_IMAGE_BYTES = 1_400_000;

  const detectRasterImageMime = (bytes: Uint8Array): string | null => {
    if (bytes.length < 12) return null;
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return "image/png";
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
    if (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return "image/webp";
    }
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
      return "image/gif";
    }
    return null;
  };

  const maybeCollectImageAsset = (filePath: string, bytes: Uint8Array): void => {
    if (imageAssets.size >= MAX_IMAGE_ASSETS) return;
    if (bytes.length === 0 || bytes.length > MAX_SINGLE_IMAGE_BYTES) return;
    if (imageAssetsBytes + bytes.length > MAX_TOTAL_IMAGE_BYTES) return;
    const lower = filePath.toLowerCase();
    if (
      !lower.includes("res/mipmap") &&
      !lower.includes("res/drawable") &&
      !lower.includes("assets/") &&
      !/icon|logo|launcher|splash|banner|img|image/.test(lower)
    ) {
      return;
    }
    const mime = detectRasterImageMime(bytes);
    if (!mime) return;
    const b64 = Buffer.from(bytes).toString("base64");
    imageAssets.set(filePath, `data:${mime};base64,${b64}`);
    imageAssetsBytes += bytes.length;
  };

  const rootBytes = inputs[0].buffer;
  const firstFormat = detectFormat(inputs[0].relativePath, rootBytes);
  const hashDigest = sha256Hex(rootBytes);
  let totalExtracted = 0;

  const isSingleArchive = inputs.length === 1 && firstFormat.isArchive;

  if (isSingleArchive) {
    const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(rootBytes)));
    try {
      const entries = await reader.getEntries();
      let processed = 0;
      for (const entry of entries) {
        if (entry.directory) continue;
        if (processed >= MAX_ARCHIVE_ENTRIES) {
          limitations.push(
            `Arsip berisi lebih dari ${MAX_ARCHIVE_ENTRIES.toLocaleString("id-ID")} file; hanya ${MAX_ARCHIVE_ENTRIES.toLocaleString("id-ID")} file pertama yang diproses.`,
          );
          break;
        }
        processed++;
        const rawLen = entry.uncompressedSize ?? 0;
        if (rawLen > MAX_SINGLE_ENTRY_BYTES) {
          extractedFiles.push({
            id: randomUUID(),
            path: normalizeSafePath(entry.filename),
            name: baseNameOf(normalizeSafePath(entry.filename)),
            directory: directoryOf(normalizeSafePath(entry.filename)),
            extension: extensionOf(entry.filename),
            category: classifyCategory(entry.filename, extensionOf(entry.filename), ""),
            size: rawLen,
            compressedSize: entry.compressedSize,
            hasTextContent: false,
            truncated: true,
            lineCount: 0,
            detectedKind: "File besar (dilewati dekompresi penuh)",
            symbols: [],
            imports: [],
            urls: [],
            content: "",
          });
          continue;
        }
        if (totalExtracted + rawLen > MAX_TOTAL_EXTRACTED_BYTES) {
          limitations.push("Batas total dekompresi (200 MB) tercapai untuk mencegah kelebihan memori.");
          break;
        }
        try {
          const data = await entry.getData!(new Uint8ArrayWriter());
          totalExtracted += data.length;
          const stored = processSingleEntry(entry.filename, data, entry.compressedSize);
          extractedFiles.push(stored);
          maybeCollectImageAsset(stored.path, data);
          if (elfCandidates.length < MAX_ELF_INSPECTIONS && isElfBytes(data)) {
            elfCandidates.push({ file: stored, bytes: data });
          }
        } catch {
          limitations.push(`Sebagian entry arsip tidak dapat diekstrak: ${entry.filename}`);
        }
      }
    } finally {
      await reader.close();
    }
  } else {
    for (const item of inputs.slice(0, MAX_ARCHIVE_ENTRIES)) {
      const data = new Uint8Array(item.buffer);
      totalExtracted += data.length;
      if (totalExtracted > MAX_TOTAL_EXTRACTED_BYTES) {
        limitations.push("Batas total pembacaan (200 MB) tercapai.");
        break;
      }
      const stored = processSingleEntry(item.relativePath, data);
      extractedFiles.push(stored);
      maybeCollectImageAsset(stored.path, data);
      if (elfCandidates.length < MAX_ELF_INSPECTIONS && isElfBytes(data)) {
        elfCandidates.push({ file: stored, bytes: data });
      }
    }
  }

  for (const candidate of elfCandidates) {
    try {
      const inspection = await inspectElfWithSystemTools(candidate.bytes);
      if (inspection) {
        candidate.file.nativeInspection = inspection;
        for (const s of inspection.strings) {
          if (/^(?:https?|wss?):\/\//i.test(s) && !candidate.file.urls.includes(s)) {
            candidate.file.urls.push(s);
          }
        }
      }
    } catch {
      limitations.push(`Inspeksi readelf/objdump dilewati untuk ${candidate.file.path}.`);
    }
  }

  extractedFiles.sort((a, b) => a.path.localeCompare(b.path));

  const fileMap = new Map<string, StoredFile>();
  for (const f of extractedFiles) {
    fileMap.set(f.path, f);
  }

  const manifestFile =
    extractedFiles.find((f) => f.path.toLowerCase() === "androidmanifest.xml") ??
    extractedFiles.find((f) => f.category === "manifest");
  const manifest = manifestFile?.manifest ?? null;

  const dexSummaries = extractedFiles
    .filter((f) => f.dexSummary !== undefined)
    .map((f) => f.dexSummary!);

  if (firstFormat.isAndroidPackage && dexSummaries.length > 0) {
    limitations.push(
      "Untuk dekompilasi Java/Smali penuh (JADX & Apktool), jalankan tab Engine REA (GitHub Actions). Di backend web ini, analisis APK mencakup ekstraksi struktur DEX, dekode AndroidManifest.xml biner, serta inspeksi ELF/native menggunakan readelf, objdump, dan strings.",
    );
  }

  const urlSet = new Set<string>();
  for (const f of extractedFiles) {
    for (const u of f.urls) urlSet.add(u);
  }
  const discoveredUrls = [...urlSet].slice(0, 150);

  const stats: AnalysisStats = {
    totalFiles: extractedFiles.length,
    totalBytes: extractedFiles.reduce((sum, f) => sum + f.size, 0),
    codeFiles: extractedFiles.filter((f) => f.category === "code").length,
    resourceFiles: extractedFiles.filter((f) => f.category === "resource").length,
    nativeFiles: extractedFiles.filter((f) => f.category === "native").length,
    dexFiles: extractedFiles.filter((f) => f.category === "dex").length,
    configFiles: extractedFiles.filter((f) => f.category === "config").length,
    totalLinesOfCode: extractedFiles.reduce((sum, f) => sum + f.lineCount, 0),
    totalDexClasses: dexSummaries.reduce((sum, d) => sum + d.classCount, 0),
    totalDexMethods: dexSummaries.reduce((sum, d) => sum + d.methodCount, 0),
    discoveredUrls: discoveredUrls.length,
  };

  const sessionName =
    inputs.length === 1
      ? baseNameOf(normalizeSafePath(inputs[0].relativePath))
      : normalizeSafePath(inputs[0].relativePath).split("/")[0] || "Folder Proyek";

  const workflow = buildDeterministicWorkflow(
    sessionName,
    manifest,
    dexSummaries,
    extractedFiles,
    discoveredUrls,
    limitations,
  );

  const network = buildStaticNetworkProfile(extractedFiles, dexSummaries, manifest);
  const simulator = buildSimulatorModel(
    sessionName,
    manifest,
    dexSummaries,
    extractedFiles,
    network,
    imageAssets,
  );

  const session: StoredSession = {
    sessionId: randomUUID(),
    name: sessionName,
    uploadMode: isSingleArchive ? "archive" : uploadMode,
    primaryFormat: firstFormat,
    createdAt: Date.now(),
    createdAtIso: new Date().toISOString(),
    sha256: hashDigest,
    stats,
    manifest,
    dexSummaries,
    discoveredUrls,
    files: extractedFiles,
    fileMap,
    workflow,
    network,
    dynamicCapture: null,
    simulator,
    limitations,
  };

  sessions.set(session.sessionId, session);
  persistSession(session);
  return session;
}

export function getSession(sessionId: string): StoredSession | undefined {
  pruneSessions();
  return sessions.get(sessionId) ?? hydrateSessionFromDisk(sessionId);
}

export function deleteSession(sessionId: string): boolean {
  const existed = sessions.delete(sessionId);
  removeSessionFile(sessionId);
  return existed;
}

export function listSessions(): Array<{
  sessionId: string;
  name: string;
  label: string;
  totalFiles: number;
  createdAt: string;
}> {
  pruneSessions();
  return [...sessions.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((s) => ({
      sessionId: s.sessionId,
      name: s.name,
      label: s.primaryFormat.label,
      totalFiles: s.stats.totalFiles,
      createdAt: s.createdAtIso,
    }));
}

export function toSessionSummary(session: StoredSession): SessionSummary {
  const manifestWithoutXml = session.manifest
    ? {
        packageName: session.manifest.packageName,
        versionName: session.manifest.versionName,
        versionCode: session.manifest.versionCode,
        minSdkVersion: session.manifest.minSdkVersion,
        targetSdkVersion: session.manifest.targetSdkVersion,
        applicationName: session.manifest.applicationName,
        debuggable: session.manifest.debuggable,
        allowBackup: session.manifest.allowBackup,
        usesCleartextTraffic: session.manifest.usesCleartextTraffic,
        permissions: session.manifest.permissions,
        activities: session.manifest.activities,
        launcherActivities: session.manifest.launcherActivities,
        services: session.manifest.services,
        receivers: session.manifest.receivers,
        providers: session.manifest.providers,
        metaData: session.manifest.metaData,
        warnings: session.manifest.warnings,
      }
    : null;

  return {
    sessionId: session.sessionId,
    name: session.name,
    uploadMode: session.uploadMode,
    primaryFormat: session.primaryFormat,
    createdAt: session.createdAtIso,
    sha256: session.sha256,
    stats: session.stats,
    manifest: manifestWithoutXml,
    dexSummaries: session.dexSummaries.map((d) => ({
      fileName: d.fileName,
      version: d.version,
      classCount: d.classCount,
      methodCount: d.methodCount,
      stringCount: d.stringCount,
      packages: d.packages,
      urls: d.urls,
    })),
    discoveredUrls: session.discoveredUrls,
    files: session.files.map((f) => ({
      id: f.id,
      path: f.path,
      name: f.name,
      directory: f.directory,
      extension: f.extension,
      category: f.category,
      size: f.size,
      compressedSize: f.compressedSize,
      sha256: f.sha256,
      hasTextContent: f.hasTextContent,
      truncated: f.truncated,
      lineCount: f.lineCount,
      detectedKind: f.detectedKind,
      symbols: f.symbols,
      imports: f.imports,
      urls: f.urls,
    })),
    workflow: session.workflow,
    network: session.network,
    dynamicCapture: session.dynamicCapture,
    simulator: session.simulator,
    clonePlan: session.clonePlan ?? null,
    limitations: session.limitations,
  };
}

export function getFileDetail(session: StoredSession, filePath: string): FileEntryDetail | null {
  const file = session.fileMap.get(filePath);
  if (!file) return null;
  return {
    id: file.id,
    path: file.path,
    name: file.name,
    directory: file.directory,
    extension: file.extension,
    category: file.category,
    size: file.size,
    compressedSize: file.compressedSize,
    sha256: file.sha256,
    hasTextContent: file.hasTextContent,
    truncated: file.truncated,
    lineCount: file.lineCount,
    detectedKind: file.detectedKind,
    symbols: file.symbols,
    imports: file.imports,
    urls: file.urls,
    content: file.content,
    binaryHeader: file.binaryHeader,
    nativeInspection: file.nativeInspection,
    manifest: file.manifest,
    dexOverview: file.dexSummary
      ? {
          fileName: file.dexSummary.fileName,
          version: file.dexSummary.version,
          fileSize: file.dexSummary.fileSize,
          checksum: file.dexSummary.checksum,
          stringCount: file.dexSummary.stringCount,
          typeCount: file.dexSummary.typeCount,
          protoCount: file.dexSummary.protoCount,
          fieldCount: file.dexSummary.fieldCount,
          methodCount: file.dexSummary.methodCount,
          classCount: file.dexSummary.classCount,
          packages: file.dexSummary.packages,
          classesTruncated: file.dexSummary.classesTruncated,
          urls: file.dexSummary.urls,
          interestingStrings: file.dexSummary.interestingStrings,
          warnings: file.dexSummary.warnings,
          sampleClasses: file.dexSummary.classes.slice(0, 120),
        }
      : undefined,
  };
}

export function searchSessionText(session: StoredSession, query: string): TextSearchResult {
  const q = query.trim().toLowerCase();
  if (!q) return { query, totalMatches: 0, hits: [] };
  const hits: TextSearchResult["hits"] = [];
  const MAX_HITS = 150;

  for (const file of session.files) {
    if (hits.length >= MAX_HITS) break;
    if (file.path.toLowerCase().includes(q)) {
      hits.push({
        path: file.path,
        line: 1,
        preview: file.path,
        matchType: "filename",
      });
    }
    if (file.dexSummary) {
      for (const cls of file.dexSummary.classes) {
        if (hits.length >= MAX_HITS) break;
        if (cls.name.toLowerCase().includes(q)) {
          hits.push({
            path: file.path,
            line: 1,
            preview: `class ${cls.name}`,
            matchType: "dex-class",
          });
        }
        for (const m of cls.methods) {
          if (hits.length >= MAX_HITS) break;
          if (m.name.toLowerCase().includes(q)) {
            hits.push({
              path: file.path,
              line: 1,
              preview: `${cls.name} -> ${m.signature}`,
              matchType: "dex-method",
            });
          }
        }
      }
      for (const s of file.dexSummary.interestingStrings) {
        if (hits.length >= MAX_HITS) break;
        if (s.toLowerCase().includes(q)) {
          hits.push({
            path: file.path,
            line: 1,
            preview: s,
            matchType: "string",
          });
        }
      }
    }
    if (file.hasTextContent && file.content) {
      const lines = file.content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (hits.length >= MAX_HITS) break;
        if (lines[i].toLowerCase().includes(q)) {
          hits.push({
            path: file.path,
            line: i + 1,
            preview: lines[i].trim().slice(0, 180),
            matchType: "content",
          });
        }
      }
    }
  }

  return {
    query,
    totalMatches: hits.length,
    hits,
  };
}
