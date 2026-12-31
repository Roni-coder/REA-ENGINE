import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Play,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  GitHubArtifactItem,
  GitHubArtifactResult,
  GitHubReaExplanation,
  GitHubWorkflowRun,
} from "../../shared/types";
import {
  dispatchGitHubEngine,
  explainReaJson,
  extractGitHubArtifactJson,
  fetchGitHubArtifacts,
  fetchGitHubRuns,
} from "../api/client";
import { formatBytes } from "../utils/format";

const STORAGE_CONFIG_KEY = "rea_github_engine_config_v1";
const STORAGE_TOKEN_KEY = "rea_github_engine_token_v1";

const WORKFLOW_YAML_TEMPLATE = `name: REA Analyze APK

on:
  workflow_dispatch:
    inputs:
      apk_url:
        description: "URL file APK yang akan dianalisis"
        required: true
        type: string

permissions:
  contents: read

jobs:
  analyze:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"
      - name: Install Apktool dan JADX
        run: |
          mkdir -p tools work out
          curl -fsSL -o tools/apktool.jar "https://bitbucket.org/iBotPeaches/apktool/downloads/apktool_2.9.3.jar"
          printf '#!/usr/bin/env bash\nexec java -Xmx2g -jar "$(dirname "$0")/apktool.jar" "$@"\n' > tools/apktool
          chmod +x tools/apktool
          curl -fsSL -o tools/jadx.zip "https://github.com/skylot/jadx/releases/download/v1.5.0/jadx-1.5.0.zip"
          unzip -q tools/jadx.zip -d tools/jadx && chmod +x tools/jadx/bin/jadx
          echo "$PWD/tools" >> "$GITHUB_PATH"
          echo "$PWD/tools/jadx/bin" >> "$GITHUB_PATH"
      - name: Download APK
        env:
          APK_URL: \${{ inputs.apk_url }}
        run: |
          [[ "$APK_URL" =~ ^https?:// ]] || exit 1
          curl -fsSL --max-filesize 209715200 -o target.apk "$APK_URL"
      - name: Jalankan REA CLI, Apktool, dan JADX
        run: |
          npx -y rea-agents@latest inspect-artifact target.apk --json > out/rea-result.json || echo '{}' > out/rea-result.json
          apktool d -f -o work/apktool target.apk || true
          jadx -d work/jadx --no-res --deobf target.apk || true
      - name: Upload hasil analisis
        uses: actions/upload-artifact@v4
        with:
          name: rea-result
          path: out/rea-result.json`;

function runStatusMeta(run: GitHubWorkflowRun): { label: string; tone: string } {
  if (run.status === "completed") {
    if (run.conclusion === "success") return { label: "Selesai (Berhasil)", tone: "text-emerald-700" };
    if (run.conclusion === "failure") return { label: "Gagal", tone: "text-red-700" };
    if (run.conclusion === "cancelled") return { label: "Dibatalkan", tone: "text-slate-500" };
    return { label: `Selesai (${run.conclusion ?? "-"})`, tone: "text-slate-700" };
  }
  if (run.status === "in_progress") return { label: "Sedang Berjalan", tone: "text-blue-700" };
  if (run.status === "queued" || run.status === "waiting") {
    return { label: "Menunggu Antrean", tone: "text-amber-700" };
  }
  return { label: run.status, tone: "text-slate-600" };
}

function formatRunDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface GitHubEnginePanelProps {
  onBusyChange?: (busy: boolean) => void;
}

export function GitHubEnginePanel({ onBusyChange }: GitHubEnginePanelProps) {
  const [owner, setOwner] = useState("Roni-coder");
  const [repo, setRepo] = useState("REA-ENGINE");
  const [workflow, setWorkflow] = useState("rea-analyze.yml");
  const [branch, setBranch] = useState("main");
  const [token, setToken] = useState("");
  const [rememberToken, setRememberToken] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [apkUrl, setApkUrl] = useState("");

  const [dispatching, setDispatching] = useState(false);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [runs, setRuns] = useState<GitHubWorkflowRun[]>([]);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);
  const [loadingArtifactsFor, setLoadingArtifactsFor] = useState<number | null>(null);
  const [artifactsByRun, setArtifactsByRun] = useState<Record<number, GitHubArtifactItem[]>>({});
  const [extractingId, setExtractingId] = useState<number | null>(null);

  const [artifactResult, setArtifactResult] = useState<GitHubArtifactResult | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<GitHubReaExplanation | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);

  const [guideOpen, setGuideOpen] = useState(false);
  const [copiedYaml, setCopiedYaml] = useState(false);
  const localJsonInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onBusyChange?.(explaining || dispatching || loadingRuns || extractingId !== null);
  }, [explaining, dispatching, loadingRuns, extractingId, onBusyChange]);

  useEffect(() => {
    return () => {
      onBusyChange?.(false);
    };
  }, [onBusyChange]);

  useEffect(() => {
    try {
      const savedConfig = localStorage.getItem(STORAGE_CONFIG_KEY);
      if (savedConfig) {
        const parsed = JSON.parse(savedConfig) as Partial<{
          owner: string;
          repo: string;
          workflow: string;
          branch: string;
        }>;
        if (parsed.owner) setOwner(parsed.owner);
        if (parsed.repo) setRepo(parsed.repo);
        if (parsed.workflow) setWorkflow(parsed.workflow);
        if (parsed.branch) setBranch(parsed.branch);
      }
      const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY);
      if (savedToken) {
        setToken(savedToken);
        setRememberToken(true);
      }
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_CONFIG_KEY,
        JSON.stringify({ owner, repo, workflow, branch }),
      );
    } catch {
      return;
    }
  }, [owner, repo, workflow, branch]);

  useEffect(() => {
    try {
      if (rememberToken && token.trim()) {
        localStorage.setItem(STORAGE_TOKEN_KEY, token.trim());
      } else {
        localStorage.removeItem(STORAGE_TOKEN_KEY);
      }
    } catch {
      return;
    }
  }, [rememberToken, token]);

  const handleClearToken = () => {
    setToken("");
    setRememberToken(false);
    try {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
    } catch {
      return;
    }
  };

  const handleRefreshRuns = async () => {
    setLoadingRuns(true);
    setError(null);
    try {
      const items = await fetchGitHubRuns({ token, owner, repo, perPage: 5 });
      setRuns(items);
      if (items.length === 0) {
        setNotice("Belum ada riwayat workflow run di repository ini.");
      } else {
        setNotice(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat status workflow runs.");
    } finally {
      setLoadingRuns(false);
    }
  };

  const handleDispatch = async () => {
    setDispatching(true);
    setError(null);
    setNotice(null);
    try {
      await dispatchGitHubEngine({ token, owner, repo, workflow, branch, apkUrl });
      setNotice(
        `Workflow ${workflow} berhasil dipicu di ${owner}/${repo} (branch ${branch}). Menunggu status terbaru...`,
      );
      window.setTimeout(() => {
        void handleRefreshRuns();
      }, 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memicu workflow GitHub Actions.");
    } finally {
      setDispatching(false);
    }
  };

  const handleLoadArtifacts = async (runId: number) => {
    setActiveRunId(runId);
    setLoadingArtifactsFor(runId);
    setError(null);
    try {
      const items = await fetchGitHubArtifacts({ token, owner, repo, runId });
      setArtifactsByRun((prev) => ({ ...prev, [runId]: items }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat daftar artifact.");
    } finally {
      setLoadingArtifactsFor(null);
    }
  };

  const handleExtractArtifact = async (artifact: GitHubArtifactItem) => {
    setExtractingId(artifact.id);
    setError(null);
    setExplanation(null);
    setExplainError(null);
    try {
      const result = await extractGitHubArtifactJson({
        token,
        owner,
        repo,
        artifactId: artifact.id,
      });
      setArtifactResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengunduh artifact JSON.");
    } finally {
      setExtractingId(null);
    }
  };

  const handleLocalJsonFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setExplanation(null);
    setExplainError(null);
    try {
      const text = await file.text();
      let parsedOk = false;
      try {
        JSON.parse(text);
        parsedOk = true;
      } catch {
        parsedOk = false;
      }
      setArtifactResult({
        fileName: file.name,
        rawText: text.slice(0, 300_000),
        truncated: text.length > 300_000,
        availableFiles: [file.name],
        parsedOk,
      });
    } catch {
      setError("File JSON lokal tidak dapat dibaca.");
    }
  };

  const handleExplainWithAi = async () => {
    if (!artifactResult?.rawText) return;
    setExplaining(true);
    setExplainError(null);
    try {
      const res = await explainReaJson(artifactResult.rawText, artifactResult.fileName);
      setExplanation(res);
    } catch (err) {
      setExplainError(
        err instanceof Error ? err.message : "Gagal meminta penjelasan dari Gemini AI.",
      );
    } finally {
      setExplaining(false);
    }
  };

  const handleCopyYaml = async () => {
    try {
      await navigator.clipboard.writeText(WORKFLOW_YAML_TEMPLATE);
      setCopiedYaml(true);
      window.setTimeout(() => setCopiedYaml(false), 1800);
    } catch {
      return;
    }
  };

  const handleDownloadJson = () => {
    if (!artifactResult) return;
    const blob = new Blob([artifactResult.rawText], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = artifactResult.fileName.split("/").pop() || "rea-result.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeArtifacts = activeRunId !== null ? (artifactsByRun[activeRunId] ?? []) : [];

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            Runner Eksternal Gratis · GitHub Actions + Gemini AI
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Engine REA (GitHub Actions)
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Picu workflow REA CLI langsung di repository GitHub Anda, pantau status run, ambil
            artifact JSON hasil analisis, lalu minta Gemini AI menjelaskannya dalam Bahasa
            Indonesia.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={localJsonInputRef}
            type="file"
            accept=".json,.txt"
            className="hidden"
            onChange={(e) => {
              void handleLocalJsonFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => localJsonInputRef.current?.click()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Muat JSON Lokal
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {notice}
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">GitHub Owner</span>
            <input
              type="text"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="Roni-coder"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">GitHub Repo</span>
            <input
              type="text"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="REA-ENGINE"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Workflow File</span>
            <input
              type="text"
              value={workflow}
              onChange={(e) => setWorkflow(e.target.value)}
              placeholder="rea-analyze.yml"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Branch</span>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="main"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              GitHub Personal Access Token (Fine-grained · Actions: Read & write)
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type={showToken ? "text" : "password"}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="github_pat_..."
                  autoComplete="off"
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pr-9 pl-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? "Sembunyikan token" : "Tampilkan token"}
                  className="absolute top-2 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700"
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {token && (
                <button
                  type="button"
                  onClick={handleClearToken}
                  aria-label="Hapus token"
                  className="cursor-pointer rounded-md border border-slate-200 p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={rememberToken}
                onChange={(e) => setRememberToken(e.target.checked)}
                className="rounded border-slate-300"
              />
              Simpan token hanya di browser ini (localStorage) · tidak pernah dikirim ke log server
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700">
              URL APK yang akan dianalisis (tautan langsung https://...)
            </span>
            <input
              type="url"
              value={apkUrl}
              onChange={(e) => setApkUrl(e.target.value)}
              placeholder="https://example.com/releases/app-debug.apk"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <span className="block text-xs text-slate-500">
              Pastikan file APK dapat diunduh langsung oleh runner GitHub Actions (mis. dari GitHub
              Release draft atau penyimpanan cloud).
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <button
            type="button"
            disabled={dispatching || !token.trim() || !apkUrl.trim()}
            onClick={() => void handleDispatch()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
          >
            {dispatching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            Jalankan Analisis di GitHub Actions
          </button>

          <button
            type="button"
            disabled={loadingRuns || !token.trim()}
            onClick={() => void handleRefreshRuns()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
          >
            {loadingRuns ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Cek Ulang Status
          </button>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Status Workflow Run Terbaru ({runs.length})
          </h2>
          <p className="text-xs text-slate-500">Menampilkan hingga 5 run terakhir</p>
        </div>

        {runs.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white px-6 py-8 text-center text-sm text-slate-500">
            Klik &ldquo;Cek Ulang Status&rdquo; untuk memuat riwayat run dari {owner}/{repo}.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Run</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Branch</th>
                  <th className="px-4 py-2.5 font-medium">Waktu</th>
                  <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {runs.map((run) => {
                  const meta = runStatusMeta(run);
                  const isActive = activeRunId === run.id;
                  return (
                    <tr key={run.id} className={isActive ? "bg-blue-50/60" : "hover:bg-slate-50"}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">
                          {run.displayTitle || run.name}{" "}
                          <span className="font-mono text-slate-500 tabular-nums">
                            #{run.runNumber}
                          </span>
                        </p>
                        <p className="text-slate-500">{run.event}</p>
                      </td>
                      <td className={`px-4 py-2.5 font-medium whitespace-nowrap ${meta.tone}`}>
                        {meta.label}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {run.headBranch}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {formatRunDate(run.createdAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            disabled={loadingArtifactsFor === run.id}
                            onClick={() => void handleLoadArtifacts(run.id)}
                            className="cursor-pointer font-medium text-blue-700 hover:text-blue-900 disabled:opacity-60"
                          >
                            {loadingArtifactsFor === run.id ? "Memuat..." : "Lihat Artifact"}
                          </button>
                          {run.htmlUrl && (
                            <a
                              href={run.htmlUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                            >
                              GitHub
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {activeRunId !== null && (
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="text-xs font-semibold text-slate-900">
              Artifact untuk Run ID {activeRunId}
            </h3>
            {loadingArtifactsFor === activeRunId ? (
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
                Mengambil daftar artifact...
              </div>
            ) : activeArtifacts.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Belum ada artifact untuk run ini (mungkin workflow masih berjalan atau gagal
                sebelum tahap upload).
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100">
                {activeArtifacts.map((art) => (
                  <li key={art.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <div>
                      <p className="font-mono text-xs font-medium text-slate-900">{art.name}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {formatBytes(art.sizeInBytes)}
                        {art.expired ? " · kedaluwarsa" : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={art.expired || extractingId === art.id}
                      onClick={() => void handleExtractArtifact(art)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
                    >
                      {extractingId === art.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      Ambil & Baca JSON
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {artifactResult && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">
                File hasil: <span className="font-mono text-slate-800">{artifactResult.fileName}</span>
                {artifactResult.truncated ? " · sebagian dipotong" : ""}
                {!artifactResult.parsedOk ? " · bukan JSON valid penuh" : ""}
              </p>
              <h2 className="mt-1 text-base font-semibold text-slate-900">
                Hasil Analisis JSON dari REA
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadJson}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh JSON
              </button>
              <button
                type="button"
                disabled={explaining}
                onClick={() => void handleExplainWithAi()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                {explaining ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Menganalisis dengan AI...
                  </>
                ) : (
                  "Jelaskan Hasil dengan Gemini AI"
                )}
              </button>
            </div>
          </div>

          {explainError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              {explainError}
            </div>
          )}

          {explanation && (
            <div className="space-y-4 border-t border-slate-200 pt-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Penjelasan AI (Bahasa Indonesia)
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-800">
                  {explanation.summary}
                </p>
              </div>

              {explanation.workflowOverview && (
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">Gambaran Alur Kerja</h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    {explanation.workflowOverview}
                  </p>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                {explanation.keyFindings.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">Temuan Utama</h4>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-700">
                      {explanation.keyFindings.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {explanation.networkFindings.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Komunikasi Jaringan & API
                    </h4>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-700">
                      {explanation.networkFindings.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {explanation.modificationSuggestions.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">
                    Saran Bagian yang Bisa Diperiksa / Diubah
                  </h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-700">
                    {explanation.modificationSuggestions.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {explanation.limitations.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-slate-700">Keterbatasan</h4>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-500">
                    {explanation.limitations.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <pre className="max-h-96 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs leading-5 text-slate-100">
            {artifactResult.rawText}
          </pre>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between px-5 py-4 text-left"
        >
          <span className="text-sm font-semibold text-slate-900">
            Panduan Setup Workflow GitHub (.github/workflows/rea-analyze.yml)
          </span>
          {guideOpen ? (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-500" />
          )}
        </button>

        {guideOpen && (
          <div className="space-y-3 border-t border-slate-200 px-5 py-4">
            <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-slate-600">
              <li>
                Tambahkan file <span className="font-mono">.github/workflows/rea-analyze.yml</span>{" "}
                ke repository GitHub Anda (sudah dibuat juga di project ini).
              </li>
              <li>
                Buat Fine-grained Personal Access Token di GitHub dengan akses khusus ke repo Anda
                dan izin <span className="font-medium">Actions: Read and write</span> serta{" "}
                <span className="font-medium">Contents: Read</span>.
              </li>
              <li>
                Masukkan Owner, Repo, Token, dan URL APK di formulir atas, lalu jalankan analisis.
              </li>
            </ol>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleCopyYaml()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copiedYaml ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedYaml ? "YAML Tersalin" : "Salin YAML"}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs leading-5 text-slate-100">
              {WORKFLOW_YAML_TEMPLATE}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
