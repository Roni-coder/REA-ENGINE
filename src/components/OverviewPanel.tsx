import { ArrowUpRight } from "lucide-react";
import type { SessionSummary } from "../../shared/types";
import { formatBytes } from "../utils/format";

interface OverviewPanelProps {
  session: SessionSummary;
  onOpenFile: (path: string) => void;
  onGoToWorkflow: () => void;
  onGoToAiSearch: () => void;
}

export function OverviewPanel({
  session,
  onOpenFile,
  onGoToWorkflow,
  onGoToAiSearch,
}: OverviewPanelProps) {
  const { stats, manifest } = session;
  const dexSummaries = Array.isArray(session.dexSummaries) ? session.dexSummaries : [];
  const discoveredUrls = Array.isArray(session.discoveredUrls) ? session.discoveredUrls : [];
  const limitations = Array.isArray(session.limitations) ? session.limitations : [];
  const sessionFiles = Array.isArray(session.files) ? session.files : [];

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">
            {session.primaryFormat.label} · Diunggah sebagai{" "}
            {session.uploadMode === "archive"
              ? "Arsip"
              : session.uploadMode === "folder"
                ? "Folder"
                : session.uploadMode === "single"
                  ? "File Tunggal"
                  : "Banyak File"}
          </p>
          <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight text-slate-900">
            {manifest?.packageName ?? session.name}
          </h1>
          <p className="mt-1 font-mono text-xs text-slate-500">
            SHA-256: {session.sha256.slice(0, 24)}…
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGoToWorkflow}
            className="cursor-pointer rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            Lihat Alur Kerja
          </button>
          <button
            type="button"
            onClick={onGoToAiSearch}
            className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Cari Kode dengan AI
          </button>
        </div>
      </div>

      <section className="grid grid-cols-2 divide-y divide-slate-200 border-b border-slate-200 pb-6 sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
        <div className="py-2 sm:pr-6">
          <p className="text-xs text-slate-500">Total File</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.totalFiles.toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {formatBytes(stats.totalBytes)}
          </p>
        </div>
        <div className="py-2 sm:px-6">
          <p className="text-xs text-slate-500">File Kode & DEX</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {(stats.codeFiles + stats.dexFiles).toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {stats.totalLinesOfCode.toLocaleString("id-ID")} baris terbaca
          </p>
        </div>
        <div className="py-2 sm:px-6">
          <p className="text-xs text-slate-500">Kelas / Metode DEX</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.totalDexClasses.toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {stats.totalDexMethods.toLocaleString("id-ID")} metode
          </p>
        </div>
        <div className="py-2 sm:pl-6">
          <p className="text-xs text-slate-500">URL / Native</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.discoveredUrls.toLocaleString("id-ID")}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {stats.nativeFiles.toLocaleString("id-ID")} file native
          </p>
        </div>
      </section>

      {manifest && (
        <section className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">
              Struktur AndroidManifest.xml
            </h2>
            <button
              type="button"
              onClick={() => {
                const mf = sessionFiles.find((f) => f.category === "manifest");
                if (mf) onOpenFile(mf.path);
              }}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
            >
              Buka XML terdekode
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <dl className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">Versi Aplikasi</dt>
              <dd className="mt-0.5 font-mono text-sm font-medium text-slate-900 tabular-nums">
                {manifest.versionName ?? "-"} (kode {manifest.versionCode ?? "-"})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">SDK Android</dt>
              <dd className="mt-0.5 font-mono text-sm font-medium text-slate-900 tabular-nums">
                min {manifest.minSdkVersion ?? "?"} · target {manifest.targetSdkVersion ?? "?"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Flag Utama</dt>
              <dd className="mt-0.5 text-sm text-slate-800">
                Debug: {manifest.debuggable === null ? "tidak disebut" : manifest.debuggable ? "ya" : "tidak"} ·
                Backup: {manifest.allowBackup === null ? "default" : manifest.allowBackup ? "ya" : "tidak"}
              </dd>
            </div>
            <div className="sm:col-span-3">
              <dt className="text-xs text-slate-500">Launcher Activity</dt>
              <dd className="mt-0.5 font-mono text-xs text-slate-900 break-all">
                {manifest.launcherActivities.join(", ") || "Tidak ditemukan launcher eksplisit"}
              </dd>
            </div>
          </dl>

          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Activity ({manifest.activities.length})
              </h3>
              <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                {manifest.activities.length === 0 ? (
                  <p className="px-4 py-4 text-xs text-slate-500">Tidak ada Activity tercatat.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {manifest.activities.map((act) => (
                      <li key={act.name} className="px-3 py-2">
                        <p className="truncate font-mono text-xs font-medium text-slate-900">
                          {act.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {act.isLauncher ? "Launcher Utama" : "Activity"}
                          {act.exported !== undefined ? ` · exported: ${act.exported}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Izin Aplikasi ({manifest.permissions.length})
              </h3>
              <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                {manifest.permissions.length === 0 ? (
                  <p className="px-4 py-4 text-xs text-slate-500">Tidak ada izin tambahan.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {manifest.permissions.map((perm) => (
                      <li key={perm} className="px-3 py-2 font-mono text-xs text-slate-800 break-all">
                        {perm}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {dexSummaries.length > 0 && (
        <section>
          <h2 className="text-base font-semibold text-slate-900">Ringkasan Paket Bytecode DEX</h2>
          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">File DEX</th>
                  <th className="px-4 py-2.5 font-medium">Paket Terbesar</th>
                  <th className="px-4 py-2.5 text-right font-medium">Kelas</th>
                  <th className="px-4 py-2.5 text-right font-medium">Metode</th>
                  <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dexSummaries.map((dex) => (
                  <tr key={dex.fileName} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                      {dex.fileName}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">
                      {dex.packages
                        .slice(0, 3)
                        .map((p) => p.packageName)
                        .join(", ") || "-"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                      {dex.classCount.toLocaleString("id-ID")}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                      {dex.methodCount.toLocaleString("id-ID")}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenFile(dex.fileName)}
                        className="cursor-pointer font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
                      >
                        Telusuri
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {discoveredUrls.length > 0 && (
        <section>
          <h2 className="text-base font-semibold text-slate-900">
            Endpoint & URL yang Terdeteksi ({discoveredUrls.length})
          </h2>
          <div className="mt-3 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white">
            <ul className="divide-y divide-slate-100">
              {discoveredUrls.slice(0, 60).map((url) => (
                <li key={url} className="px-4 py-2 font-mono text-xs text-slate-700 break-all">
                  {url}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {limitations.length > 0 && (
        <section className="border-t border-slate-200 pt-6">
          <h2 className="text-sm font-semibold text-slate-900">Catatan & Batasan Analisis</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-600">
            {limitations.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
