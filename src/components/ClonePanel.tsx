import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import type {
  CloneBlueprintAiPlan,
  CloneGeneratedFile,
  CloneProjectOptions,
  CloneProjectPreview,
} from "../../shared/types";
import {
  downloadCloneProjectZip,
  requestAiClonePlan,
  requestClonePreview,
} from "../api/client";

interface ClonePanelProps {
  sessionId: string;
  initialAppName: string;
  initialPackageName: string | null;
  initialClonePlan?: CloneBlueprintAiPlan | null;
  onUpdateClonePlan: (plan: CloneBlueprintAiPlan) => void;
  onBusyChange: (busy: boolean) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ClonePanel({
  sessionId,
  initialAppName,
  initialPackageName,
  initialClonePlan,
  onUpdateClonePlan,
  onBusyChange,
}: ClonePanelProps) {
  const [options, setOptions] = useState<CloneProjectOptions | null>(null);
  const [preview, setPreview] = useState<CloneProjectPreview | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const activeSessionRef = useRef(sessionId);
  activeSessionRef.current = sessionId;

  useEffect(() => {
    onBusyChange(generatingAi);
  }, [generatingAi, onBusyChange]);

  const loadPreview = useCallback(
    async (override?: Partial<CloneProjectOptions>, syncForm = false) => {
      const targetSession = sessionId;
      setLoadingPreview(true);
      setError(null);
      try {
        const nextPreview = await requestClonePreview(targetSession, override);
        if (activeSessionRef.current !== targetSession) return;
        setPreview(nextPreview);
        if (syncForm) {
          setOptions(nextPreview.options);
        }
        setSelectedPath((prev) => {
          if (prev && nextPreview.files.some((f) => f.path === prev)) return prev;
          return (
            nextPreview.files.find((f) => f.path === "CLONE_BLUEPRINT.md")?.path ??
            nextPreview.files[0]?.path ??
            null
          );
        });
      } catch (err) {
        if (activeSessionRef.current !== targetSession) return;
        setError(err instanceof Error ? err.message : "Gagal menyusun pratinjau proyek clone.");
      } finally {
        if (activeSessionRef.current === targetSession) {
          setLoadingPreview(false);
        }
      }
    },
    [sessionId],
  );

  useEffect(() => {
    void loadPreview(undefined, true);
  }, [loadPreview]);

  const updateField = <K extends keyof CloneProjectOptions>(
    key: K,
    value: CloneProjectOptions[K],
  ) => {
    setNotice(null);
    setOptions((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const handleRefreshPreview = () => {
    if (!options) return;
    setNotice(null);
    void loadPreview(options, true);
  };

  const handleDownloadZip = async () => {
    if (!options) return;
    const targetSession = sessionId;
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const { fileName } = await downloadCloneProjectZip(targetSession, options);
      if (activeSessionRef.current !== targetSession) return;
      setNotice(`Berhasil membuat dan mengunduh ${fileName}. Ekstrak lalu buka di Android Studio.`);
    } catch (err) {
      if (activeSessionRef.current !== targetSession) return;
      setError(err instanceof Error ? err.message : "Gagal mengunduh ZIP proyek clone.");
    } finally {
      if (activeSessionRef.current === targetSession) {
        setExporting(false);
      }
    }
  };

  const handleGenerateAiPlan = async () => {
    if (!options) return;
    const targetSession = sessionId;
    setGeneratingAi(true);
    setError(null);
    setNotice(null);
    try {
      const { clonePlan, preview: nextPreview } = await requestAiClonePlan(targetSession, options);
      if (activeSessionRef.current !== targetSession) return;
      onUpdateClonePlan(clonePlan);
      setPreview(nextPreview);
      setOptions(nextPreview.options);
      setSelectedPath("CLONE_BLUEPRINT.md");
      setNotice("Blueprint rekonstruksi AI selesai dan otomatis dimasukkan ke CLONE_BLUEPRINT.md.");
    } catch (err) {
      if (activeSessionRef.current !== targetSession) return;
      setError(
        err instanceof Error ? err.message : "Gagal menyusun blueprint rekonstruksi dengan AI.",
      );
    } finally {
      if (activeSessionRef.current === targetSession) {
        setGeneratingAi(false);
      }
    }
  };

  const selectedFile: CloneGeneratedFile | null =
    preview?.files.find((f) => f.path === selectedPath) ?? preview?.files[0] ?? null;

  const activeAiPlan = preview?.aiPlan ?? initialClonePlan ?? null;

  const handleCopyFile = async () => {
    if (!selectedFile) return;
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-5 py-6 sm:px-8">
      <div className="space-y-2 border-b border-slate-200 pb-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>Clean-Room Reconstruction</span>
          <span aria-hidden="true">·</span>
          <span>Android Studio Kotlin Project</span>
          {initialPackageName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{initialPackageName}</span>
            </>
          )}
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Clone Proyek APK
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
          Bangun kerangka proyek Android Studio (Kotlin) baru dengan nama aplikasi dan{" "}
          <span className="font-mono text-xs text-slate-800">package name</span> berbeda dari
          bukti statis{" "}
          <span className="font-medium text-slate-800">{initialAppName}</span>. REA bersifat{" "}
          <span className="italic">read-only</span> dan tidak memodifikasi atau menandatangani
          ulang file APK biner pihak ketiga; fitur ini menghasilkan kode sumber bersih siap buka
          dan build di Android Studio.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">Identitas Aplikasi Baru</h2>
            <p className="text-xs text-slate-500">
              Ubah nama dan package ID agar proyek terpisah sepenuhnya dari aplikasi sumber.
            </p>
          </div>

          {!options && loadingPreview ? (
            <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              Menyiapkan konfigurasi awal...
            </div>
          ) : options ? (
            <div className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">Nama Aplikasi Baru</span>
                <input
                  type="text"
                  value={options.appName}
                  maxLength={60}
                  onChange={(e) => updateField("appName", e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">Package Name Baru</span>
                <input
                  type="text"
                  value={options.packageName}
                  maxLength={120}
                  onChange={(e) => updateField("packageName", e.target.value.toLowerCase())}
                  placeholder="com.contoh.appclone"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Version Name</span>
                  <input
                    type="text"
                    value={options.versionName}
                    maxLength={32}
                    onChange={(e) => updateField("versionName", e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Version Code</span>
                  <input
                    type="number"
                    min={1}
                    value={options.versionCode}
                    onChange={(e) =>
                      updateField("versionCode", Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Min SDK</span>
                  <input
                    type="number"
                    min={21}
                    max={35}
                    value={options.minSdk}
                    onChange={(e) => updateField("minSdk", Number(e.target.value) || 24)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Target SDK</span>
                  <input
                    type="number"
                    min={21}
                    max={36}
                    value={options.targetSdk}
                    onChange={(e) => updateField("targetSdk", Number(e.target.value) || 34)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </label>
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-4">
                <p className="text-xs font-medium text-slate-700">Modul yang Disertakan</p>
                {(
                  [
                    ["includeLayouts", "Layout XML untuk setiap Activity"],
                    ["includeStrings", "Sumber teks (strings.xml)"],
                    ["includeApiStubs", "Interface Retrofit dari endpoint terdeteksi"],
                    ["includePermissions", "Daftar izin dari manifest sumber"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={options[key]}
                      onChange={(e) => updateField(key, e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => void handleDownloadZip()}
                  disabled={exporting || loadingPreview}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {exporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span className="whitespace-nowrap">
                    {exporting ? "Membuat arsip ZIP..." : "Unduh Proyek (.zip)"}
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleRefreshPreview}
                    disabled={loadingPreview}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {loadingPreview ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span className="whitespace-nowrap">Perbarui</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleGenerateAiPlan()}
                    disabled={generatingAi || loadingPreview}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {generatingAi ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                    )}
                    <span className="whitespace-nowrap">Blueprint AI</span>
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </section>

        <div className="min-w-0 space-y-6 lg:col-span-8">
          {preview && (
            <section className="rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                <div className="flex min-w-0 items-center gap-2">
                  <FolderOpen className="h-4 w-4 shrink-0 text-slate-500" />
                  <span className="truncate font-mono text-xs font-semibold text-slate-900">
                    {preview.rootFolderName}/
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-slate-500">
                  <span>{preview.summary.screenCount} layar</span>
                  <span aria-hidden="true">·</span>
                  <span>{preview.summary.layoutCount} layout</span>
                  <span aria-hidden="true">·</span>
                  <span>{preview.summary.endpointCount} endpoint</span>
                  <span aria-hidden="true">·</span>
                  <span>{preview.summary.totalFiles} file</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(preview.summary.totalBytes)}</span>
                </div>
              </div>

              {preview.warnings.length > 0 && (
                <div className="space-y-1 border-b border-amber-200 bg-amber-50/70 px-5 py-3 text-xs text-amber-900">
                  {preview.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-12">
                <div className="max-h-[420px] overflow-y-auto border-b border-slate-200 p-2 md:col-span-4 md:border-r md:border-b-0">
                  {preview.files.map((file) => {
                    const active = selectedFile?.path === file.path;
                    const shortName = file.path.split("/").pop() ?? file.path;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => setSelectedPath(file.path)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                          active
                            ? "bg-blue-50 font-medium text-blue-800"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <FileCode2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              active ? "text-blue-700" : "text-slate-400"
                            }`}
                          />
                          <span className="truncate font-mono">{shortName}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
                          {formatBytes(file.sizeBytes)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex min-w-0 flex-col md:col-span-8">
                  {selectedFile ? (
                    <>
                      <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate font-mono text-xs font-medium text-slate-900">
                            {selectedFile.path}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {selectedFile.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyFile()}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          {copied ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copied ? "Disalin" : "Salin"}</span>
                        </button>
                      </div>
                      <pre className="max-h-[365px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                        <code>{selectedFile.content}</code>
                      </pre>
                    </>
                  ) : (
                    <div className="p-8 text-center text-sm text-slate-500">
                      Pilih file di daftar kiri untuk melihat isi kode.
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {activeAiPlan && (
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Blueprint Rekonstruksi AI
                </h2>
                <span className="text-xs text-slate-500">
                  Tersedia di CLONE_BLUEPRINT.md saat diunduh
                </span>
              </div>

              <p className="text-sm leading-relaxed text-slate-700">{activeAiPlan.summary}</p>

              {activeAiPlan.architectureSteps.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-900">Langkah Arsitektur</h3>
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
                    {activeAiPlan.architectureSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {activeAiPlan.moduleNotes.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-900">Peta Modul</h3>
                  <div className="divide-y divide-slate-100 border-y border-slate-100">
                    {activeAiPlan.moduleNotes.map((m, i) => (
                      <div key={i} className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-12 sm:gap-4">
                        <div className="font-mono text-xs font-medium text-slate-900 sm:col-span-3">
                          {m.module}
                        </div>
                        <div className="space-y-0.5 text-sm text-slate-700 sm:col-span-9">
                          <p>{m.purpose}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            Bukti: {m.sourceEvidence}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeAiPlan.permissionsReview.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-900">Tinjauan Izin</h3>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                    {activeAiPlan.permissionsReview.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {activeAiPlan.caveats.length > 0 && (
                <div className="space-y-1.5 border-t border-slate-100 pt-3">
                  <h3 className="text-xs font-semibold text-slate-900">Batasan & Catatan</h3>
                  <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
                    {activeAiPlan.caveats.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
