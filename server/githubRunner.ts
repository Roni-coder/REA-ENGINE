import { configure, Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";
import type {
  GitHubArtifactItem,
  GitHubArtifactResult,
  GitHubWorkflowRun,
} from "../shared/types.js";

configure({ useWebWorkers: false });

const GITHUB_API_BASE = "https://api.github.com";
const MAX_ARTIFACT_ZIP_BYTES = 25 * 1024 * 1024;
const MAX_JSON_OUTPUT_CHARS = 300_000;

export class GitHubRunnerError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface GitHubTargetParams {
  token: string;
  owner: string;
  repo: string;
}

function validateToken(token: string): string {
  const clean = token.trim();
  if (!clean) {
    throw new GitHubRunnerError("Masukkan GitHub Personal Access Token terlebih dahulu.", 401);
  }
  if (clean.length > 300 || /[\r\n\s]/.test(clean)) {
    throw new GitHubRunnerError("Format GitHub Token tidak valid.", 400);
  }
  return clean;
}

function validateIdentifier(value: string, label: string): string {
  const clean = value.trim();
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(clean) || clean === "." || clean === "..") {
    throw new GitHubRunnerError(`${label} tidak valid.`, 400);
  }
  return clean;
}

function validateWorkflowFile(workflow: string): string {
  const clean = workflow.trim();
  if (!/^[A-Za-z0-9._-]{1,120}\.ya?ml$/i.test(clean)) {
    throw new GitHubRunnerError("Nama file workflow harus berakhiran .yml atau .yaml.", 400);
  }
  return clean;
}

function validateBranch(branch: string): string {
  const clean = branch.trim();
  if (!/^[A-Za-z0-9._/\-]{1,120}$/.test(clean) || clean.includes("..")) {
    throw new GitHubRunnerError("Nama branch tidak valid.", 400);
  }
  return clean;
}

function validateApkUrl(rawUrl: string): string {
  const clean = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new GitHubRunnerError("URL APK tidak valid. Gunakan tautan lengkap https://...", 400);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new GitHubRunnerError("URL APK harus menggunakan skema https:// atau http://.", 400);
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "169.254.169.254" ||
    host.endsWith(".local")
  ) {
    throw new GitHubRunnerError("URL APK tidak boleh mengarah ke alamat lokal/internal.", 400);
  }
  return parsed.toString();
}

function buildGitHubHeaders(token: string, accept = "application/vnd.github+json"): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "REA-Studio-Web",
  };
}

async function readGitHubErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  let detail = "";
  if (text.trim()) {
    try {
      const json = JSON.parse(text) as { message?: unknown };
      if (typeof json.message === "string") detail = json.message;
    } catch {
      detail = text.slice(0, 180);
    }
  }
  if (res.status === 401) {
    return "GitHub menolak token (401). Periksa apakah Personal Access Token valid dan belum kedaluwarsa.";
  }
  if (res.status === 403) {
    return `Akses GitHub ditolak (403). Pastikan token memiliki izin Actions: Read and write.${detail ? ` Detail: ${detail}` : ""}`;
  }
  if (res.status === 404) {
    return `Resource GitHub tidak ditemukan (404). Periksa owner, repo, branch, dan nama file workflow.${detail ? ` Detail: ${detail}` : ""}`;
  }
  return `Permintaan ke GitHub API gagal (${res.status})${detail ? `: ${detail}` : ""}`;
}

export async function dispatchGitHubWorkflow(params: GitHubTargetParams & {
  workflow: string;
  branch: string;
  apkUrl: string;
}): Promise<{ dispatched: true }> {
  const token = validateToken(params.token);
  const owner = validateIdentifier(params.owner, "GitHub Owner");
  const repo = validateIdentifier(params.repo, "GitHub Repo");
  const workflow = validateWorkflowFile(params.workflow);
  const branch = validateBranch(params.branch);
  const apkUrl = validateApkUrl(params.apkUrl);

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      ...buildGitHubHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ref: branch,
      inputs: {
        apk_url: apkUrl,
      },
    }),
  });

  if (res.status !== 204 && !res.ok) {
    throw new GitHubRunnerError(await readGitHubErrorMessage(res), res.status);
  }
  return { dispatched: true };
}

export async function listGitHubRuns(
  params: GitHubTargetParams & { perPage?: number },
): Promise<GitHubWorkflowRun[]> {
  const token = validateToken(params.token);
  const owner = validateIdentifier(params.owner, "GitHub Owner");
  const repo = validateIdentifier(params.repo, "GitHub Repo");
  const perPage = Math.max(1, Math.min(20, Math.floor(params.perPage ?? 5)));

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?per_page=${perPage}`;
  const res = await fetch(url, { headers: buildGitHubHeaders(token) });
  if (!res.ok) {
    throw new GitHubRunnerError(await readGitHubErrorMessage(res), res.status);
  }

  const data = (await res.json()) as {
    workflow_runs?: Array<Record<string, unknown>>;
  };
  const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
  return runs.map((r) => ({
    id: Number(r.id ?? 0),
    name: String(r.name ?? ""),
    displayTitle: String(r.display_title ?? r.name ?? ""),
    status: String(r.status ?? "unknown"),
    conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
    headBranch: String(r.head_branch ?? ""),
    event: String(r.event ?? ""),
    runNumber: Number(r.run_number ?? 0),
    htmlUrl: typeof r.html_url === "string" ? r.html_url : "",
    createdAt: String(r.created_at ?? ""),
    updatedAt: String(r.updated_at ?? ""),
  }));
}

export async function listGitHubRunArtifacts(
  params: GitHubTargetParams & { runId: number },
): Promise<GitHubArtifactItem[]> {
  const token = validateToken(params.token);
  const owner = validateIdentifier(params.owner, "GitHub Owner");
  const repo = validateIdentifier(params.repo, "GitHub Repo");
  if (!Number.isInteger(params.runId) || params.runId <= 0) {
    throw new GitHubRunnerError("ID workflow run tidak valid.", 400);
  }

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${params.runId}/artifacts`;
  const res = await fetch(url, { headers: buildGitHubHeaders(token) });
  if (!res.ok) {
    throw new GitHubRunnerError(await readGitHubErrorMessage(res), res.status);
  }

  const data = (await res.json()) as {
    artifacts?: Array<Record<string, unknown>>;
  };
  const items = Array.isArray(data.artifacts) ? data.artifacts : [];
  return items.map((a) => ({
    id: Number(a.id ?? 0),
    name: String(a.name ?? ""),
    sizeInBytes: Number(a.size_in_bytes ?? 0),
    expired: Boolean(a.expired),
    createdAt: String(a.created_at ?? ""),
  }));
}

export async function downloadAndExtractArtifactJson(
  params: GitHubTargetParams & { artifactId: number },
): Promise<GitHubArtifactResult> {
  const token = validateToken(params.token);
  const owner = validateIdentifier(params.owner, "GitHub Owner");
  const repo = validateIdentifier(params.repo, "GitHub Repo");
  if (!Number.isInteger(params.artifactId) || params.artifactId <= 0) {
    throw new GitHubRunnerError("ID artifact tidak valid.", 400);
  }

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/artifacts/${params.artifactId}/zip`;
  const res = await fetch(url, {
    headers: buildGitHubHeaders(token),
    redirect: "follow",
  });
  if (!res.ok) {
    throw new GitHubRunnerError(await readGitHubErrorMessage(res), res.status);
  }

  const lenHeader = Number(res.headers.get("content-length") ?? 0);
  if (lenHeader > MAX_ARTIFACT_ZIP_BYTES) {
    throw new GitHubRunnerError("Ukuran artifact ZIP melebihi batas 25 MB.", 413);
  }

  const arrayBuffer = await res.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_ARTIFACT_ZIP_BYTES) {
    throw new GitHubRunnerError("Ukuran artifact ZIP melebihi batas 25 MB.", 413);
  }

  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(arrayBuffer)));
  try {
    const entries = await reader.getEntries();
    const fileEntries = entries.filter((e) => !e.directory);
    const availableFiles = fileEntries.map((e) => e.filename);
    const target =
      fileEntries.find((e) => e.filename.toLowerCase().endsWith("rea-result.json")) ??
      fileEntries.find((e) => e.filename.toLowerCase().endsWith(".json")) ??
      fileEntries[0];

    if (!target || !target.getData) {
      throw new GitHubRunnerError("Artifact ZIP tidak berisi file JSON hasil analisis.", 422);
    }

    const bytes = await target.getData(new Uint8ArrayWriter());
    const fullText = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    const truncated = fullText.length > MAX_JSON_OUTPUT_CHARS;
    const rawText = truncated ? fullText.slice(0, MAX_JSON_OUTPUT_CHARS) : fullText;
    let parsedOk = false;
    try {
      JSON.parse(fullText);
      parsedOk = true;
    } catch {
      parsedOk = false;
    }

    return {
      fileName: target.filename,
      rawText,
      truncated,
      availableFiles,
      parsedOk,
    };
  } finally {
    await reader.close();
  }
}
