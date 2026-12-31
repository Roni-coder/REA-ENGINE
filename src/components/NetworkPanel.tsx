import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, GitBranch, Loader2, Search, Trash2, Upload } from "lucide-react";
import type {
  DynamicCaptureReport,
  DynamicRequestEntry,
  StaticNetworkProfile,
} from "../../shared/types";
import {
  removeDynamicCapture,
  requestAiNetworkAnalysis,
  uploadDynamicCapture,
} from "../api/client";
import { basisLabel, formatBytes } from "../utils/format";

interface NetworkPanelProps {
  sessionId: string;
  network: StaticNetworkProfile;
  dynamicCapture: DynamicCaptureReport | null;
  onUpdateNetwork: (network: StaticNetworkProfile) => void;
  onUpdateCapture: (capture: DynamicCaptureReport | null) => void;
  onOpenFile: (path: string) => void;
  onBusyChange?: (busy: boolean) => void;
}

type NetworkSubTab = "static" | "dynamic" | "reconcile";

export function NetworkPanel({
  sessionId,
  network,
  dynamicCapture,
  onUpdateNetwork,
  onUpdateCapture,
  onOpenFile,
  onBusyChange,
}: NetworkPanelProps) {
  const [subTab, setSubTab] = useState<NetworkSubTab>("static");
  const [endpointQuery, setEndpointQuery] = useState("");
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [reconcileFilter, setReconcileFilter] = useState<
    "all" | "both" | "static-only" | "dynamic-only"
  >("all");
  const [selectedRequest, setSelectedRequest] = useState<DynamicRequestEntry | null>(null);

  const [uploadingCapture, setUploadingCapture] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onBusyChange?.(aiLoading || uploadingCapture);
  }, [aiLoading, uploadingCapture, onBusyChange]);

  useEffect(() => {
    return () => {
      onBusyChange?.(false);
    };
  }, [onBusyChange]);

  const safeLibraries = Array.isArray(network?.libraries) ? network.libraries : [];
  const safeEndpoints = Array.isArray(network?.endpoints) ? network.endpoints : [];
  const safeDomains = Array.isArray(network?.domains) ? network.domains : [];
  const safeChains = Array.isArray(network?.callChains) ? network.callChains : [];
  const safeRequests = Array.isArray(dynamicCapture?.requests) ? dynamicCapture.requests : [];
  const safeReconciliation = Array.isArray(dynamicCapture?.reconciliation)
    ? dynamicCapture.reconciliation
    : [];

  const filteredEndpoints = useMemo(() => {
    const q = endpointQuery.trim().toLowerCase();
    return safeEndpoints.filter((ep) => {
      if (domainFilter !== "all" && ep.host !== domainFilter) return false;
      if (
        q &&
        !ep.url.toLowerCase().includes(q) &&
        !ep.sourceFile.toLowerCase().includes(q) &&
        !(ep.methodHint ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeEndpoints, domainFilter, endpointQuery]);

  const filteredReconcile = useMemo(() => {
    return safeReconciliation.filter((item) => {
      const both = item.staticMatched && item.dynamicCount > 0;
      if (reconcileFilter === "both") return both;
      if (reconcileFilter === "static-only") return item.staticMatched && item.dynamicCount === 0;
      if (reconcileFilter === "dynamic-only") return !item.staticMatched && item.dynamicCount > 0;
      return true;
    });
  }, [safeReconciliation, reconcileFilter]);

  const handleCaptureUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingCapture(true);
    setCaptureError(null);
    try {
      const report = await uploadDynamicCapture(sessionId, file);
      onUpdateCapture(report);
      setSelectedRequest(report.requests[0] ?? null);
      setSubTab("dynamic");
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : "Gagal memproses rekaman jaringan.");
    } finally {
      setUploadingCapture(false);
    }
  };

  const handleClearCapture = async () => {
    setCaptureError(null);
    try {
      await removeDynamicCapture(sessionId);
      onUpdateCapture(null);
      setSelectedRequest(null);
    } catch (err) {
      setCaptureError(
        err instanceof Error ? err.message : "Gagal menghapus rekaman jaringan.",
      );
    }
  };

  const handleRunAiNetwork = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const updated = await requestAiNetworkAnalysis(sessionId);
      onUpdateNetwork(updated);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : "Gagal melacak alur komunikasi server dengan AI.",
      );
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            Analisis Komunikasi Server · Statis ({safeEndpoints.length} endpoint, {safeLibraries.length}{" "}
            library)
            {dynamicCapture ? ` · Dinamis (${dynamicCapture.totalRequests} request)` : ""}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Alur Komunikasi Jaringan & API
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{network?.summary}</p>
        </div>

        <button
          type="button"
          disabled={aiLoading}
          onClick={() => void handleRunAiNetwork()}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          {aiLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Melacak Alur AI...
            </>
          ) : (
            <>
              <GitBranch className="h-4 w-4" />
              {network?.source === "ai" ? "Perbarui Alur AI" : "Lacak Alur ke Server (AI)"}
            </>
          )}
        </button>
      </div>

      {aiError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {aiError}
        </div>
      )}

      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            ["static", `Analisis Statis (${safeEndpoints.length})`],
            ["dynamic", `Dinamis & Rekaman (${dynamicCapture?.totalRequests ?? 0})`],
            ["reconcile", `Rekonsiliasi (${safeReconciliation.length})`],
          ] as Array<[NetworkSubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === id
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === "static" && (
        <div className="space-y-8">
          <section>
            <h2 className="text-base font-semibold text-slate-900">
              Library Jaringan Terdeteksi ({safeLibraries.length})
            </h2>
            {safeLibraries.length === 0 ? (
              <p className="mt-2 rounded-lg border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">
                Belum terdeteksi library jaringan seperti OkHttp, Retrofit, HttpURLConnection,
                WebSocket, Axios, atau Fetch pada artefak ini.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Library</th>
                      <th className="px-4 py-2.5 font-medium">Kategori</th>
                      <th className="px-4 py-2.5 font-medium">Fungsi</th>
                      <th className="px-4 py-2.5 text-right font-medium">Bukti</th>
                      <th className="px-4 py-2.5 font-medium">Sumber</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {safeLibraries.map((lib) => (
                      <tr key={lib.name} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                          {lib.name}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                          {lib.category}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{lib.description}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                          {lib.evidenceCount}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {lib.sources.slice(0, 2).map((src) => (
                              <button
                                key={src}
                                type="button"
                                onClick={() => onOpenFile(src)}
                                className="cursor-pointer font-mono text-blue-700 hover:text-blue-900 underline decoration-blue-200 underline-offset-2"
                              >
                                {src}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section>
            <h2 className="text-base font-semibold text-slate-900">
              Alur Pemanggilan ke Server ({safeChains.length})
            </h2>
            {safeChains.length === 0 ? (
              <p className="mt-2 rounded-lg border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">
                Belum cukup pola kelas atau modul untuk menyusun alur UI → Data → Request. Klik
                &ldquo;Lacak Alur ke Server (AI)&rdquo; untuk analisis lebih dalam.
              </p>
            ) : (
              <div className="mt-3 space-y-4">
                {safeChains.map((chain) => (
                  <div
                    key={chain.id}
                    className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-slate-500">
                          Dasar bukti: {basisLabel(chain.basis)}
                        </p>
                        <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                          {chain.title}
                        </h3>
                      </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-3">
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                        <p className="text-xs font-semibold text-slate-700">1. UI / Tombol / Layar</p>
                        <ul className="mt-2 space-y-1 font-mono text-xs text-slate-700">
                          {chain.uiLayer.length > 0 ? (
                            chain.uiLayer.map((item, i) => (
                              <li key={i} className="truncate">
                                {item}
                              </li>
                            ))
                          ) : (
                            <li className="text-slate-400">-</li>
                          )}
                        </ul>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                        <p className="text-xs font-semibold text-slate-700">
                          2. Layer Data / Repository
                        </p>
                        <ul className="mt-2 space-y-1 font-mono text-xs text-slate-700">
                          {chain.dataLayer.length > 0 ? (
                            chain.dataLayer.map((item, i) => (
                              <li key={i} className="truncate">
                                {item}
                              </li>
                            ))
                          ) : (
                            <li className="text-slate-400">-</li>
                          )}
                        </ul>
                      </div>
                      <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5">
                        <p className="text-xs font-semibold text-blue-900">
                          3. Klien & Request Server
                        </p>
                        <ul className="mt-2 space-y-1 font-mono text-xs text-blue-900">
                          {chain.networkLayer.length > 0 ? (
                            chain.networkLayer.map((item, i) => (
                              <li key={i} className="truncate">
                                {item}
                              </li>
                            ))
                          ) : (
                            <li className="text-slate-400">-</li>
                          )}
                        </ul>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-600">{chain.explanation}</p>

                    {chain.files.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3">
                        <span className="text-xs font-medium text-slate-500">File bukti:</span>
                        {chain.files.map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => onOpenFile(f)}
                            className="inline-flex cursor-pointer items-center gap-1 font-mono text-xs text-blue-700 hover:text-blue-900"
                          >
                            {f}
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                Endpoint, URL & Domain Tertanam ({filteredEndpoints.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={endpointQuery}
                    onChange={(e) => setEndpointQuery(e.target.value)}
                    placeholder="Filter URL atau file..."
                    className="rounded-md border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                {safeDomains.length > 0 && (
                  <select
                    value={domainFilter}
                    onChange={(e) => setDomainFilter(e.target.value)}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="all">Semua domain ({safeDomains.length})</option>
                    {safeDomains.map((d) => (
                      <option key={d.host} value={d.host}>
                        {d.host} ({d.count})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {filteredEndpoints.length === 0 ? (
              <p className="mt-3 rounded-lg border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
                Tidak ada URL atau endpoint API yang cocok dengan filter ini.
              </p>
            ) : (
              <div className="mt-3 max-h-96 overflow-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Method</th>
                      <th className="px-4 py-2.5 font-medium">URL / Endpoint</th>
                      <th className="px-4 py-2.5 font-medium">Sumber</th>
                      <th className="px-4 py-2.5 font-medium">File</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEndpoints.map((ep, idx) => (
                      <tr key={`${ep.url}-${ep.sourceFile}-${idx}`} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono font-medium text-slate-700 whitespace-nowrap">
                          {ep.methodHint ?? "-"}
                        </td>
                        <td className="px-4 py-2 font-mono text-slate-900 break-all">{ep.url}</td>
                        <td className="px-4 py-2 font-mono text-slate-500 whitespace-nowrap">
                          {ep.sourceKind}
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenFile(ep.sourceFile)}
                            className="cursor-pointer font-mono text-blue-700 hover:text-blue-900"
                          >
                            {ep.sourceFile}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {network?.providersNote && (
            <p className="border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-500">
              {network.providersNote}
            </p>
          )}
        </div>
      )}

      {subTab === "dynamic" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-8">
            <input
              ref={fileInputRef}
              type="file"
              accept=".har,.json,.log,.txt"
              className="hidden"
              onChange={(e) => {
                void handleCaptureUpload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-xl">
                <h2 className="text-sm font-semibold text-slate-900">
                  Unggah Rekaman Jaringan (.har, .json, atau log HTTP)
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Analisis rekaman request/response nyata dari sesi runtime aplikasi yang Anda miliki
                  dan berizin (mis. ekspor HAR dari proxy pengembangan atau DevTools). Header sensitif
                  seperti Authorization dan Cookie disamarkan otomatis saat ditampilkan.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingCapture}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                >
                  {uploadingCapture ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  Pilih File Rekaman
                </button>
                {dynamicCapture && (
                  <button
                    type="button"
                    onClick={() => void handleClearCapture()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                )}
              </div>
            </div>
          </div>

          {captureError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {captureError}
            </div>
          )}

          {dynamicCapture && dynamicCapture.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              {dynamicCapture.warnings.join(" ")}
            </div>
          )}

          {dynamicCapture && safeRequests.length > 0 ? (
            <div className="grid gap-6 lg:grid-cols-5">
              <div className="lg:col-span-3 overflow-auto rounded-lg border border-slate-200 bg-white max-h-[520px]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Method</th>
                      <th className="px-3 py-2.5 font-medium">Endpoint</th>
                      <th className="px-3 py-2.5 text-right font-medium">Status</th>
                      <th className="px-3 py-2.5 text-right font-medium">Waktu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {safeRequests.map((req) => {
                      const active = selectedRequest?.id === req.id;
                      const statusColor =
                        req.status >= 400
                          ? "text-red-700"
                          : req.status >= 300
                            ? "text-amber-700"
                            : req.status >= 200
                              ? "text-emerald-700"
                              : "text-slate-500";
                      return (
                        <tr
                          key={req.id}
                          onClick={() => setSelectedRequest(req)}
                          className={`cursor-pointer ${
                            active ? "bg-blue-50" : "hover:bg-slate-50"
                          }`}
                        >
                          <td className="px-3 py-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {req.method}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-700 max-w-[260px] truncate">
                            <span className="font-medium text-slate-900">{req.host}</span>
                            {req.path}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-mono font-medium tabular-nums ${statusColor}`}
                          >
                            {req.status || "-"}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                            {req.durationMs > 0 ? `${req.durationMs} ms` : "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="lg:col-span-2 rounded-lg border border-slate-200 bg-white p-4 space-y-4 max-h-[520px] overflow-auto">
                {!selectedRequest ? (
                  <p className="text-xs text-slate-500">
                    Pilih salah satu request untuk memeriksa detail header dan isi.
                  </p>
                ) : (
                  <>
                    <div>
                      <p className="font-mono text-xs font-semibold text-slate-900 break-all">
                        {selectedRequest.method} {selectedRequest.url}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 tabular-nums">
                        Status {selectedRequest.status || "-"} ·{" "}
                        {selectedRequest.mimeType || "tipe tidak disebut"} ·{" "}
                        {formatBytes(selectedRequest.responseSize)}
                      </p>
                    </div>

                    {Object.keys(selectedRequest.requestHeaders).length > 0 && (
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900">Header Request</h3>
                        <dl className="mt-1.5 space-y-1 font-mono text-xs">
                          {Object.entries(selectedRequest.requestHeaders).map(([k, v]) => (
                            <div key={k} className="break-all">
                              <span className="text-slate-500">{k}: </span>
                              <span className="text-slate-800">{v}</span>
                            </div>
                          ))}
                        </dl>
                      </div>
                    )}

                    {selectedRequest.requestPreview && (
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900">Payload Request</h3>
                        <pre className="mt-1.5 overflow-x-auto rounded bg-slate-950 p-3 text-xs text-slate-100">
                          {selectedRequest.requestPreview}
                        </pre>
                      </div>
                    )}

                    {selectedRequest.responsePreview && (
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900">Cuplikan Response</h3>
                        <pre className="mt-1.5 overflow-x-auto rounded bg-slate-950 p-3 text-xs text-slate-100">
                          {selectedRequest.responsePreview}
                        </pre>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h3 className="text-sm font-semibold text-slate-900">
                Panduan Pengamatan Runtime (Milik Sendiri & Berizin)
              </h3>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-600">
                <li>
                  Rekam lalu lintas pengujian aplikasi pada perangkat atau emulator yang Anda miliki
                  dan berizin menggunakan proxy pengembangan (mis. Charles, Proxyman, mitmproxy)
                  atau DevTools untuk aplikasi web/Electron.
                </li>
                <li>
                  Ekspor sesi rekaman ke format <span className="font-mono">.har</span> (HTTP Archive)
                  atau daftar JSON, lalu unggah ke panel di atas untuk melihat detail alur
                  request/response secara langsung.
                </li>
                <li>
                  Untuk inspeksi runtime lanjutan di komputer lokal (seperti mengamati pemanggilan
                  metode aplikasi sendiri dengan Frida), jalankan REA CLI lokal lalu bandingkan
                  log endpoint-nya melalui tab <span className="font-medium">Rekonsiliasi</span>.
                </li>
              </ol>
            </div>
          )}
        </div>
      )}

      {subTab === "reconcile" && (
        <div className="space-y-4">
          {!dynamicCapture ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
              <p className="text-sm font-medium text-slate-900">
                Belum ada rekaman jaringan dinamis yang diunggah
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Unggah file <span className="font-mono">.har</span> atau log HTTP di tab Dinamis &
                Rekaman untuk membandingkan endpoint statis di APK terhadap request nyata.
              </p>
              <button
                type="button"
                onClick={() => setSubTab("dynamic")}
                className="mt-4 cursor-pointer rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Buka Tab Dinamis
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
                {(
                  [
                    ["all", "Semua"],
                    ["both", "Cocok (Statis + Dinamis)"],
                    ["static-only", "Hanya Statis"],
                    ["dynamic-only", "Hanya Dinamis"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setReconcileFilter(val)}
                    className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                      reconcileFilter === val
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Status Rekonsiliasi</th>
                      <th className="px-4 py-2.5 font-medium">Method</th>
                      <th className="px-4 py-2.5 font-medium">Host & Path</th>
                      <th className="px-4 py-2.5 text-right font-medium">Tercatat</th>
                      <th className="px-4 py-2.5 font-medium">Bukti File Statis</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredReconcile.map((item) => {
                      const both = item.staticMatched && item.dynamicCount > 0;
                      const label = both
                        ? "Cocok"
                        : item.dynamicCount > 0
                          ? "Hanya Dinamis"
                          : "Hanya Statis";
                      const tone = both
                        ? "text-emerald-700"
                        : item.dynamicCount > 0
                          ? "text-blue-700"
                          : "text-slate-500";
                      return (
                        <tr key={item.key} className="hover:bg-slate-50">
                          <td className={`px-4 py-2.5 font-medium whitespace-nowrap ${tone}`}>
                            {label}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                            {item.methods.join(", ") || "-"}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-900 break-all">
                            {item.host}
                            {item.path}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                            {item.dynamicCount}
                          </td>
                          <td className="px-4 py-2.5">
                            {item.staticSources.length === 0 ? (
                              <span className="text-slate-400">tidak ada</span>
                            ) : (
                              item.staticSources.map((src) => (
                                <button
                                  key={src}
                                  type="button"
                                  onClick={() => onOpenFile(src)}
                                  className="mr-2 cursor-pointer font-mono text-blue-700 hover:text-blue-900"
                                >
                                  {src}
                                </button>
                              ))
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
