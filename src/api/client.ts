import type {
  AiSearchResult,
  FileEntryDetail,
  SessionSummary,
  TextSearchResult,
  WorkflowMap,
} from "../../shared/types";

export interface SessionListItem {
  sessionId: string;
  name: string;
  label: string;
  totalFiles: number;
  createdAt: string;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  let payload: unknown = null;
  if (rawText.trim().length > 0) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      if (!res.ok) {
        throw new Error(`Permintaan gagal (${res.status}). Server mengembalikan respons tidak valid.`);
      }
      throw new Error("Respons server tidak dapat dibaca sebagai JSON.");
    }
  }

  if (!res.ok) {
    const message =
      typeof payload === "object" && payload !== null && "error" in payload
        ? String((payload as { error: unknown }).error)
        : `Permintaan gagal (${res.status})`;
    throw new Error(message);
  }

  if (payload === null || typeof payload !== "object") {
    throw new Error("Respons server kosong atau tidak sesuai format.");
  }
  return payload as T;
}

function assertSessionSummary(data: unknown): SessionSummary {
  if (
    typeof data !== "object" ||
    data === null ||
    typeof (data as Partial<SessionSummary>).sessionId !== "string" ||
    !Array.isArray((data as Partial<SessionSummary>).files) ||
    typeof (data as Partial<SessionSummary>).stats !== "object" ||
    (data as Partial<SessionSummary>).stats === null ||
    typeof (data as Partial<SessionSummary>).workflow !== "object" ||
    (data as Partial<SessionSummary>).workflow === null
  ) {
    throw new Error(
      "Respons analisis tidak lengkap. Silakan coba unggah ulang file atau gunakan arsip yang lebih kecil.",
    );
  }
  const summary = data as SessionSummary;
  const network =
    summary.network && typeof summary.network === "object"
      ? summary.network
      : {
          source: "deterministic" as const,
          summary: "Belum ada ringkasan komunikasi server pada sesi ini.",
          providersNote:
            "Provider eksternal seperti JADX, Ghidra, Hopper, IDA, dan Frida tidak terpasang di lingkungan web ini.",
          libraries: [],
          endpoints: [],
          domains: [],
          callChains: [],
        };
  const simulator =
    summary.simulator &&
    typeof summary.simulator === "object" &&
    Array.isArray(summary.simulator.screens)
      ? summary.simulator
      : {
          appName: summary.name,
          packageName: summary.manifest?.packageName ?? null,
          kind: "generic" as const,
          note: "Belum ada layar UI yang dapat disimulasikan pada sesi ini.",
          screens: [],
        };
  return {
    ...summary,
    network,
    dynamicCapture: summary.dynamicCapture ?? null,
    simulator,
    clonePlan: summary.clonePlan ?? null,
  };
}

export async function fetchSessions(): Promise<SessionListItem[]> {
  const res = await fetch("/api/sessions");
  const data = await parseJsonOrThrow<{ sessions?: SessionListItem[] }>(res);
  return Array.isArray(data.sessions) ? data.sessions : [];
}

export async function fetchSession(sessionId: string): Promise<SessionSummary> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`);
  const data = await parseJsonOrThrow<unknown>(res);
  return assertSessionSummary(data);
}

export async function removeSession(sessionId: string): Promise<void> {
  await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
}

export async function uploadAndAnalyze(
  files: File[],
  relativePaths: string[],
  uploadMode: "archive" | "folder" | "files" | "single",
): Promise<SessionSummary> {
  const form = new FormData();
  for (const file of files) {
    form.append("files", file, file.name);
  }
  form.append("relativePaths", JSON.stringify(relativePaths));
  form.append("uploadMode", uploadMode);

  const res = await fetch("/api/analyze", {
    method: "POST",
    body: form,
  });
  const data = await parseJsonOrThrow<unknown>(res);
  return assertSessionSummary(data);
}

export async function fetchFileDetail(
  sessionId: string,
  filePath: string,
): Promise<FileEntryDetail> {
  const res = await fetch(
    `/api/sessions/${encodeURIComponent(sessionId)}/file?path=${encodeURIComponent(filePath)}`,
  );
  return parseJsonOrThrow<FileEntryDetail>(res);
}

export async function searchSession(
  sessionId: string,
  query: string,
): Promise<TextSearchResult> {
  const res = await fetch(
    `/api/sessions/${encodeURIComponent(sessionId)}/search?q=${encodeURIComponent(query)}`,
  );
  return parseJsonOrThrow<TextSearchResult>(res);
}

export async function requestAiWorkflow(sessionId: string): Promise<WorkflowMap> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/ai/workflow`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const data = await parseJsonOrThrow<{ workflow: WorkflowMap }>(res);
  return data.workflow;
}

export async function requestAiCodeSearch(
  sessionId: string,
  query: string,
): Promise<AiSearchResult> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/ai/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  return parseJsonOrThrow<AiSearchResult>(res);
}

export async function uploadDynamicCapture(
  sessionId: string,
  file: File,
): Promise<import("../../shared/types").DynamicCaptureReport> {
  const form = new FormData();
  form.append("capture", file, file.name);
  const res = await fetch(
    `/api/sessions/${encodeURIComponent(sessionId)}/network/capture`,
    {
      method: "POST",
      body: form,
    },
  );
  const data = await parseJsonOrThrow<{
    dynamicCapture: import("../../shared/types").DynamicCaptureReport;
  }>(res);
  return data.dynamicCapture;
}

export async function removeDynamicCapture(sessionId: string): Promise<void> {
  const res = await fetch(
    `/api/sessions/${encodeURIComponent(sessionId)}/network/capture`,
    { method: "DELETE" },
  );
  await parseJsonOrThrow<{ removed: boolean }>(res);
}

export async function requestAiNetworkAnalysis(
  sessionId: string,
): Promise<import("../../shared/types").StaticNetworkProfile> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/ai/network`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const data = await parseJsonOrThrow<{
    network: import("../../shared/types").StaticNetworkProfile;
  }>(res);
  return data.network;
}

export async function dispatchGitHubEngine(params: {
  token: string;
  owner: string;
  repo: string;
  workflow: string;
  branch: string;
  apkUrl: string;
}): Promise<{ dispatched: boolean }> {
  const res = await fetch("/api/github/dispatch", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-GitHub-Token": params.token,
    },
    body: JSON.stringify({
      owner: params.owner,
      repo: params.repo,
      workflow: params.workflow,
      branch: params.branch,
      apkUrl: params.apkUrl,
    }),
  });
  return parseJsonOrThrow<{ dispatched: boolean }>(res);
}

export async function fetchGitHubRuns(params: {
  token: string;
  owner: string;
  repo: string;
  perPage?: number;
}): Promise<import("../../shared/types").GitHubWorkflowRun[]> {
  const qs = new URLSearchParams({
    owner: params.owner,
    repo: params.repo,
    perPage: String(params.perPage ?? 5),
  });
  const res = await fetch(`/api/github/runs?${qs.toString()}`, {
    headers: { "X-GitHub-Token": params.token },
  });
  const data = await parseJsonOrThrow<{
    runs?: import("../../shared/types").GitHubWorkflowRun[];
  }>(res);
  return Array.isArray(data.runs) ? data.runs : [];
}

export async function fetchGitHubArtifacts(params: {
  token: string;
  owner: string;
  repo: string;
  runId: number;
}): Promise<import("../../shared/types").GitHubArtifactItem[]> {
  const qs = new URLSearchParams({ owner: params.owner, repo: params.repo });
  const res = await fetch(
    `/api/github/runs/${encodeURIComponent(String(params.runId))}/artifacts?${qs.toString()}`,
    {
      headers: { "X-GitHub-Token": params.token },
    },
  );
  const data = await parseJsonOrThrow<{
    artifacts?: import("../../shared/types").GitHubArtifactItem[];
  }>(res);
  return Array.isArray(data.artifacts) ? data.artifacts : [];
}

export async function extractGitHubArtifactJson(params: {
  token: string;
  owner: string;
  repo: string;
  artifactId: number;
}): Promise<import("../../shared/types").GitHubArtifactResult> {
  const res = await fetch(
    `/api/github/artifacts/${encodeURIComponent(String(params.artifactId))}/extract`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-GitHub-Token": params.token,
      },
      body: JSON.stringify({ owner: params.owner, repo: params.repo }),
    },
  );
  const data = await parseJsonOrThrow<{
    artifact: import("../../shared/types").GitHubArtifactResult;
  }>(res);
  return data.artifact;
}

export async function explainReaJson(
  rawJson: string,
  sourceLabel: string,
): Promise<import("../../shared/types").GitHubReaExplanation> {
  const res = await fetch("/api/github/explain", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawJson, sourceLabel }),
  });
  const data = await parseJsonOrThrow<{
    explanation: import("../../shared/types").GitHubReaExplanation;
  }>(res);
  return data.explanation;
}

export async function requestClonePreview(
  sessionId: string,
  options?: Partial<import("../../shared/types").CloneProjectOptions>,
): Promise<import("../../shared/types").CloneProjectPreview> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/clone/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ options: options ?? {} }),
  });
  const data = await parseJsonOrThrow<{
    preview: import("../../shared/types").CloneProjectPreview;
  }>(res);
  return data.preview;
}

export async function downloadCloneProjectZip(
  sessionId: string,
  options: import("../../shared/types").CloneProjectOptions,
): Promise<{ fileName: string }> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/clone/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ options }),
  });
  if (!res.ok) {
    const rawText = await res.text().catch(() => "");
    let message = `Gagal mengunduh ZIP proyek (${res.status}).`;
    if (rawText.trim()) {
      try {
        const parsed = JSON.parse(rawText) as { error?: unknown };
        if (typeof parsed.error === "string") message = parsed.error;
      } catch {
        message = rawText.slice(0, 160);
      }
    }
    throw new Error(message);
  }
  const disposition = res.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename="([^"]+)"/i);
  const fileName = match ? match[1] : "rea-clone-project.zip";
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName };
}

export async function requestAiClonePlan(
  sessionId: string,
  options: import("../../shared/types").CloneProjectOptions,
): Promise<{
  clonePlan: import("../../shared/types").CloneBlueprintAiPlan;
  preview: import("../../shared/types").CloneProjectPreview;
}> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/clone/ai-plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ options }),
  });
  return parseJsonOrThrow<{
    clonePlan: import("../../shared/types").CloneBlueprintAiPlan;
    preview: import("../../shared/types").CloneProjectPreview;
  }>(res);
}
