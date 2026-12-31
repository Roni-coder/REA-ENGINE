import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2, PanelLeft, Upload } from "lucide-react";
import type { FileEntryDetail, SessionSummary } from "../shared/types";
import {
  fetchFileDetail,
  fetchSession,
  fetchSessions,
  removeSession,
  requestAiWorkflow,
  uploadAndAnalyze,
  type SessionListItem,
} from "./api/client";
import { AiFinderPanel } from "./components/AiFinderPanel";
import { ClonePanel } from "./components/ClonePanel";
import { FileInspector } from "./components/FileInspector";
import { FileSidebar } from "./components/FileSidebar";
import { GitHubEnginePanel } from "./components/GitHubEnginePanel";
import { NetworkPanel } from "./components/NetworkPanel";
import { OverviewPanel } from "./components/OverviewPanel";
import { SimulatorPanel } from "./components/SimulatorPanel";
import { UploadScreen } from "./components/UploadScreen";
import { WorkflowPanel } from "./components/WorkflowPanel";

type ActiveTab =
  | "overview"
  | "inspector"
  | "workflow"
  | "simulator"
  | "network"
  | "ai"
  | "clone"
  | "github";

const SESSION_TABS: Array<[ActiveTab, string]> = [
  ["overview", "Ringkasan"],
  ["inspector", "Inspektor"],
  ["workflow", "Alur Kerja"],
  ["simulator", "Simulasi"],
  ["network", "Jaringan"],
  ["ai", "Cari AI"],
  ["clone", "Clone APK"],
  ["github", "Engine REA"],
];

export default function App() {
  const [recentSessions, setRecentSessions] = useState<SessionListItem[]>([]);
  const [session, setSession] = useState<SessionSummary | null>(null);
  const [standaloneMode, setStandaloneMode] = useState<"upload" | "github">("upload");
  const [tab, setTab] = useState<ActiveTab>("overview");
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileDetail, setFileDetail] = useState<FileEntryDetail | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [highlightEndLine, setHighlightEndLine] = useState<number | null>(null);

  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiWorkflowError, setAiWorkflowError] = useState<string | null>(null);
  const [networkBusy, setNetworkBusy] = useState(false);
  const [aiSearchBusy, setAiSearchBusy] = useState(false);
  const [cloneBusy, setCloneBusy] = useState(false);
  const [githubBusy, setGithubBusy] = useState(false);
  const [aiInitialQuery, setAiInitialQuery] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const activeSessionIdRef = useRef<string | null>(null);
  activeSessionIdRef.current = session?.sessionId ?? null;

  const isTabBusy = (id: ActiveTab): boolean => {
    if (id === "workflow") return isGeneratingAi;
    if (id === "network") return networkBusy;
    if (id === "ai") return aiSearchBusy;
    if (id === "clone") return cloneBusy;
    if (id === "github") return githubBusy;
    return false;
  };

  const refreshSessions = useCallback(async () => {
    try {
      const items = await fetchSessions();
      setRecentSessions(items);
    } catch {
      setRecentSessions([]);
    }
  }, []);

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  const openFile = useCallback(
    async (filePath: string, lineStart?: number, lineEnd?: number) => {
      if (!session) return;
      const targetSessionId = session.sessionId;
      setSelectedPath(filePath);
      setHighlightLine(lineStart ?? null);
      setHighlightEndLine(lineEnd ?? lineStart ?? null);
      setTab("inspector");
      setSidebarOpen(false);
      setFileLoading(true);
      setFileError(null);
      try {
        const detail = await fetchFileDetail(targetSessionId, filePath);
        if (activeSessionIdRef.current !== targetSessionId) return;
        setFileDetail(detail);
      } catch (err) {
        if (activeSessionIdRef.current !== targetSessionId) return;
        setFileError(err instanceof Error ? err.message : "Gagal memuat file.");
        setFileDetail(null);
      } finally {
        if (activeSessionIdRef.current === targetSessionId) {
          setFileLoading(false);
        }
      }
    },
    [session],
  );

  const handleUpload = async (
    files: File[],
    relativePaths: string[],
    uploadMode: "archive" | "folder" | "files" | "single",
  ) => {
    setIsUploading(true);
    setUploadError(null);
    try {
      const summary = await uploadAndAnalyze(files, relativePaths, uploadMode);
      setSession(summary);
      setTab("overview");
      setSelectedPath(null);
      setFileDetail(null);
      setHighlightLine(null);
      setHighlightEndLine(null);
      setIsGeneratingAi(false);
      setAiWorkflowError(null);
      setNetworkBusy(false);
      setAiSearchBusy(false);
      setCloneBusy(false);
      await refreshSessions();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Gagal menganalisis file yang diunggah.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleOpenSession = async (sessionId: string) => {
    setIsUploading(true);
    setUploadError(null);
    try {
      const summary = await fetchSession(sessionId);
      setSession(summary);
      setTab("overview");
      setSelectedPath(null);
      setFileDetail(null);
      setIsGeneratingAi(false);
      setAiWorkflowError(null);
      setNetworkBusy(false);
      setAiSearchBusy(false);
      setCloneBusy(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Sesi tidak dapat dibuka.");
      await refreshSessions();
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    await removeSession(sessionId);
    if (session?.sessionId === sessionId) {
      setSession(null);
      setIsGeneratingAi(false);
      setAiWorkflowError(null);
      setNetworkBusy(false);
      setAiSearchBusy(false);
      setCloneBusy(false);
    }
    await refreshSessions();
  };

  const handleGenerateAiWorkflow = async () => {
    if (!session) return;
    const targetSessionId = session.sessionId;
    setIsGeneratingAi(true);
    setAiWorkflowError(null);
    try {
      const workflow = await requestAiWorkflow(targetSessionId);
      setSession((prev) =>
        prev && prev.sessionId === targetSessionId ? { ...prev, workflow } : prev,
      );
    } catch (err) {
      if (activeSessionIdRef.current !== targetSessionId) return;
      setAiWorkflowError(
        err instanceof Error ? err.message : "Gagal menyusun alur kerja dengan AI.",
      );
    } finally {
      if (activeSessionIdRef.current === targetSessionId) {
        setIsGeneratingAi(false);
      }
    }
  };

  const handleAskAiAboutFile = useCallback((filePath: string) => {
    setAiInitialQuery(
      `Jelaskan fungsi file ${filePath}, perannya dalam alur kerja, dan bagian yang aman diubah.`,
    );
    setTab("ai");
  }, []);

  const clearInitialQuery = useCallback(() => {
    setAiInitialQuery(null);
  }, []);

  const showUpload = !session && standaloneMode === "upload";
  const showGithub = (!session && standaloneMode === "github") || (Boolean(session) && tab === "github");

  return (
    <div className="flex h-full flex-col bg-slate-50">
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5">
        <button
          type="button"
          onClick={() => {
            setSession(null);
            setStandaloneMode("upload");
          }}
          className="cursor-pointer text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          REA Studio
        </button>

        {session ? (
          <>
            <nav className="hidden min-w-0 items-center gap-4 overflow-x-auto md:flex xl:gap-6">
              {SESSION_TABS.map(([id, label]) => {
                const busy = isTabBusy(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 border-b-2 py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      tab === id
                        ? "border-blue-700 text-blue-700"
                        : "border-transparent text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <span>{label}</span>
                    {busy && (
                      <Loader2
                        aria-label="AI sedang berjalan"
                        className="h-3.5 w-3.5 animate-spin text-blue-600"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                aria-label="Tampilkan daftar file"
                className="cursor-pointer rounded-md border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              <a
                href={`/api/sessions/${encodeURIComponent(session.sessionId)}/export`}
                className="hidden items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 sm:inline-flex whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Ekspor JSON
              </a>
              <button
                type="button"
                onClick={() => {
                  setSession(null);
                  setStandaloneMode("upload");
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                Unggah Baru
              </button>
            </div>
          </>
        ) : (
          <nav className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setStandaloneMode("upload")}
              className={`cursor-pointer border-b-2 py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                standaloneMode === "upload"
                  ? "border-blue-700 text-blue-700"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              Unggah File
            </button>
            <button
              type="button"
              onClick={() => setStandaloneMode("github")}
              className={`inline-flex cursor-pointer items-center gap-1.5 border-b-2 py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                standaloneMode === "github"
                  ? "border-blue-700 text-blue-700"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>Engine REA (GitHub Actions)</span>
              {githubBusy && (
                <Loader2
                  aria-label="Proses sedang berjalan"
                  className="h-3.5 w-3.5 animate-spin text-blue-600"
                />
              )}
            </button>
          </nav>
        )}
      </header>

      {session && (
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-1.5 md:hidden">
          {SESSION_TABS.map(([id, label]) => {
            const busy = isTabBusy(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  tab === id ? "bg-blue-700 text-white" : "text-slate-600"
                }`}
              >
                <span>{label}</span>
                {busy && (
                  <Loader2
                    aria-label="AI sedang berjalan"
                    className={`h-3 w-3 animate-spin ${tab === id ? "text-white" : "text-blue-600"}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {session && (
          <div
            className={`${
              sidebarOpen
                ? "fixed inset-y-14 left-0 z-30 flex shadow-xl lg:static lg:shadow-none"
                : "hidden lg:flex"
            }`}
          >
            <FileSidebar
              sessionId={session.sessionId}
              files={session.files}
              selectedPath={selectedPath}
              onSelectFile={(path, line) => void openFile(path, line)}
            />
          </div>
        )}

        {session && sidebarOpen && (
          <button
            type="button"
            aria-label="Tutup panel file"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 top-14 z-20 bg-slate-900/20 lg:hidden"
          />
        )}

        <div className={showUpload ? "flex flex-1 flex-col overflow-y-auto" : "hidden"}>
          <UploadScreen
            isUploading={isUploading}
            error={uploadError}
            recentSessions={recentSessions}
            onUpload={handleUpload}
            onOpenSession={handleOpenSession}
            onDeleteSession={handleDeleteSession}
          />
        </div>

        {session && (
          <main
            key={session.sessionId}
            className={tab === "github" ? "hidden" : "min-w-0 flex-1 overflow-y-auto bg-slate-50"}
          >
            <div className={tab === "overview" ? "block" : "hidden"}>
              <OverviewPanel
                session={session}
                onOpenFile={(path) => void openFile(path)}
                onGoToWorkflow={() => setTab("workflow")}
                onGoToAiSearch={() => setTab("ai")}
              />
            </div>

            <div className={tab === "inspector" ? "h-full" : "hidden"}>
              <FileInspector
                detail={fileDetail}
                loading={fileLoading}
                error={fileError}
                highlightLine={highlightLine}
                highlightEndLine={highlightEndLine}
                onAskAiAboutFile={handleAskAiAboutFile}
              />
            </div>

            <div className={tab === "workflow" ? "block" : "hidden"}>
              <WorkflowPanel
                workflow={session.workflow}
                isGeneratingAi={isGeneratingAi}
                aiError={aiWorkflowError}
                isActive={tab === "workflow"}
                onGenerateAiWorkflow={() => void handleGenerateAiWorkflow()}
                onOpenFile={(path) => void openFile(path)}
              />
            </div>

            <div className={tab === "simulator" ? "block" : "hidden"}>
              <SimulatorPanel
                simulator={session.simulator}
                onOpenFile={(path) => void openFile(path)}
                onAskAi={(q) => {
                  setAiInitialQuery(q);
                  setTab("ai");
                }}
              />
            </div>

            <div className={tab === "network" ? "block" : "hidden"}>
              <NetworkPanel
                sessionId={session.sessionId}
                network={session.network}
                dynamicCapture={session.dynamicCapture ?? null}
                onUpdateNetwork={(network) => {
                  const targetSessionId = session.sessionId;
                  setSession((prev) =>
                    prev && prev.sessionId === targetSessionId ? { ...prev, network } : prev,
                  );
                }}
                onUpdateCapture={(dynamicCapture) => {
                  const targetSessionId = session.sessionId;
                  setSession((prev) =>
                    prev && prev.sessionId === targetSessionId
                      ? { ...prev, dynamicCapture }
                      : prev,
                  );
                }}
                onOpenFile={(path) => void openFile(path)}
                onBusyChange={setNetworkBusy}
              />
            </div>

            <div className={tab === "ai" ? "block" : "hidden"}>
              <AiFinderPanel
                sessionId={session.sessionId}
                isAndroidPackage={session.primaryFormat.isAndroidPackage || Boolean(session.manifest)}
                initialQuery={aiInitialQuery}
                onClearInitialQuery={clearInitialQuery}
                onOpenFileAtLine={(path, lineStart, lineEnd) =>
                  void openFile(path, lineStart, lineEnd)
                }
                onBusyChange={setAiSearchBusy}
              />
            </div>

            <div className={tab === "clone" ? "block" : "hidden"}>
              <ClonePanel
                sessionId={session.sessionId}
                initialAppName={session.simulator.appName}
                initialPackageName={session.manifest?.packageName ?? null}
                initialClonePlan={session.clonePlan ?? null}
                onUpdateClonePlan={(clonePlan) => {
                  const targetSessionId = session.sessionId;
                  setSession((prev) =>
                    prev && prev.sessionId === targetSessionId ? { ...prev, clonePlan } : prev,
                  );
                }}
                onBusyChange={setCloneBusy}
              />
            </div>
          </main>
        )}

        <div className={showGithub ? "min-w-0 flex-1 overflow-y-auto bg-slate-50" : "hidden"}>
          <GitHubEnginePanel onBusyChange={setGithubBusy} />
        </div>
      </div>
    </div>
  );
}

