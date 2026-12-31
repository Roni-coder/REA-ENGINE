import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Download, Loader2, Search } from "lucide-react";
import type { FileEntryDetail } from "../../shared/types";
import { categoryLabel, formatBytes } from "../utils/format";

interface FileInspectorProps {
  detail: FileEntryDetail | null;
  loading: boolean;
  error: string | null;
  highlightLine: number | null;
  highlightEndLine: number | null;
  onAskAiAboutFile: (path: string) => void;
}

export function FileInspector({
  detail,
  loading,
  error,
  highlightLine,
  highlightEndLine,
  onAskAiAboutFile,
}: FileInspectorProps) {
  const [viewMode, setViewMode] = useState<"structured" | "code">("code");
  const [copied, setCopied] = useState(false);
  const [dexFilter, setDexFilter] = useState("");
  const [expandedClass, setExpandedClass] = useState<string | null>(null);
  const highlightRef = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    if (!detail) return;
    if (detail.dexOverview || detail.manifest) {
      setViewMode(highlightLine ? "code" : "structured");
    } else {
      setViewMode("code");
    }
    setDexFilter("");
    setExpandedClass(null);
  }, [detail?.path, highlightLine]);

  useEffect(() => {
    if (highlightLine && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [detail?.path, highlightLine, viewMode]);

  const filteredDexClasses = useMemo(() => {
    if (!detail?.dexOverview) return [];
    const q = dexFilter.trim().toLowerCase();
    return detail.dexOverview.sampleClasses.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.methods.some((m) => m.name.toLowerCase().includes(q)),
    );
  }, [detail?.dexOverview, dexFilter]);

  const handleCopy = async () => {
    if (!detail?.content) return;
    await navigator.clipboard.writeText(detail.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (!detail?.content) return;
    const blob = new Blob([detail.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${detail.name}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
        Memuat detail file...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6">
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
        <p className="text-base font-medium text-slate-800">Pilih file dari panel kiri</p>
        <p className="mt-1 max-w-md text-sm text-slate-500">
          Inspektor menampilkan kode sumber bernomor baris, AndroidManifest.xml yang sudah
          didekode, struktur kelas & metode DEX, atau header heksadesimal untuk file biner.
        </p>
      </div>
    );
  }

  const lines = detail.hasTextContent && detail.content ? detail.content.split("\n") : [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
        <div className="min-w-0">
          <p className="truncate font-mono text-sm font-semibold text-slate-900">{detail.path}</p>
          <p className="text-xs text-slate-500 tabular-nums">
            {categoryLabel(detail.category)} · {detail.detectedKind} · {formatBytes(detail.size)}
            {detail.lineCount > 0 ? ` · ${detail.lineCount.toLocaleString("id-ID")} baris` : ""}
            {detail.truncated ? " · Sebagian dipotong" : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(detail.dexOverview || detail.manifest) && (
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("structured")}
                className={`cursor-pointer rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  viewMode === "structured"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {detail.dexOverview ? "Paket & Kelas" : "Terstruktur"}
              </button>
              <button
                type="button"
                onClick={() => setViewMode("code")}
                className={`cursor-pointer rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  viewMode === "code"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {detail.dexOverview ? "Outline Kode" : "XML"}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => onAskAiAboutFile(detail.path)}
            className="cursor-pointer rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-100 whitespace-nowrap"
          >
            Tanya AI
          </button>

          {detail.hasTextContent && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Tersalin" : "Salin"}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-white">
        {detail.dexOverview && viewMode === "structured" ? (
          <div className="mx-auto max-w-5xl space-y-6 p-6">
            <dl className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4">
              <div>
                <dt className="text-xs text-slate-500">Versi / Checksum</dt>
                <dd className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                  DEX {detail.dexOverview.version} · {detail.dexOverview.checksum}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Kelas</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {detail.dexOverview.classCount.toLocaleString("id-ID")}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Metode</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {detail.dexOverview.methodCount.toLocaleString("id-ID")}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">String</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {detail.dexOverview.stringCount.toLocaleString("id-ID")}
                </dd>
              </div>
            </dl>

            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={dexFilter}
                onChange={(e) => setDexFilter(e.target.value)}
                placeholder="Filter nama kelas atau metode..."
                className="w-full rounded-md border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {filteredDexClasses.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-slate-500">
                  Tidak ada kelas yang cocok.
                </p>
              ) : (
                filteredDexClasses.map((cls) => {
                  const open = expandedClass === cls.name;
                  return (
                    <div key={cls.name}>
                      <button
                        type="button"
                        onClick={() => setExpandedClass(open ? null : cls.name)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-slate-50"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {open ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          )}
                          <span className="truncate font-mono text-xs font-medium text-slate-900">
                            {cls.name}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                          {cls.fields.length} field · {cls.methods.length} metode
                        </span>
                      </button>
                      {open && (
                        <div className="border-t border-slate-100 bg-slate-50 px-10 py-3 font-mono text-xs">
                          {cls.superClass && (
                            <p className="mb-2 text-slate-600">extends {cls.superClass}</p>
                          )}
                          {cls.fields.length > 0 && (
                            <div className="mb-3">
                              <p className="mb-1 font-sans text-xs font-semibold text-slate-700">
                                Field
                              </p>
                              <ul className="space-y-0.5 text-slate-700">
                                {cls.fields.map((f, i) => (
                                  <li key={`${f.name}-${i}`}>
                                    {f.type} {f.name}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {cls.methods.length > 0 && (
                            <div>
                              <p className="mb-1 font-sans text-xs font-semibold text-slate-700">
                                Metode
                              </p>
                              <ul className="space-y-0.5 text-slate-800">
                                {cls.methods.map((m, i) => (
                                  <li key={`${m.signature}-${i}`}>
                                    <span className="text-slate-400">
                                      {m.isDirect ? "direct" : "virtual"}{" "}
                                    </span>
                                    {m.signature}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : detail.manifest && viewMode === "structured" ? (
          <div className="mx-auto max-w-4xl space-y-6 p-6">
            <dl className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500">Package Name</dt>
                <dd className="mt-0.5 font-mono text-sm font-medium text-slate-900">
                  {detail.manifest.packageName ?? "-"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Versi / SDK</dt>
                <dd className="mt-0.5 font-mono text-sm text-slate-900 tabular-nums">
                  {detail.manifest.versionName ?? "-"} ({detail.manifest.versionCode ?? "-"}) · SDK{" "}
                  {detail.manifest.minSdkVersion ?? "?"}–{detail.manifest.targetSdkVersion ?? "?"}
                </dd>
              </div>
            </dl>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Service ({detail.manifest.services.length}) · Receiver ({detail.manifest.receivers.length}) · Provider ({detail.manifest.providers.length})
              </h3>
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                {[
                  ...detail.manifest.services.map((x) => ({ kind: "Service", ...x })),
                  ...detail.manifest.receivers.map((x) => ({ kind: "Receiver", ...x })),
                  ...detail.manifest.providers.map((x) => ({ kind: "Provider", ...x })),
                ].map((item, i) => (
                  <li key={`${item.kind}-${item.name}-${i}`} className="px-4 py-2.5">
                    <p className="font-mono text-xs font-medium text-slate-900 break-all">
                      {item.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {item.kind}
                      {item.exported !== undefined ? ` · exported: ${item.exported}` : ""}
                      {item.intentActions.length > 0
                        ? ` · ${item.intentActions.join(", ")}`
                        : ""}
                    </p>
                  </li>
                ))}
                {detail.manifest.services.length +
                  detail.manifest.receivers.length +
                  detail.manifest.providers.length ===
                  0 && (
                  <li className="px-4 py-4 text-xs text-slate-500">
                    Tidak ada Service, Receiver, atau Provider terdaftar.
                  </li>
                )}
              </ul>
            </div>
          </div>
        ) : detail.hasTextContent ? (
          <table className="w-full border-collapse font-mono text-xs leading-6">
            <tbody>
              {lines.map((line, idx) => {
                const lineNum = idx + 1;
                const isHighlighted =
                  highlightLine !== null &&
                  lineNum >= highlightLine &&
                  lineNum <= (highlightEndLine ?? highlightLine);
                return (
                  <tr
                    key={lineNum}
                    ref={lineNum === highlightLine ? highlightRef : undefined}
                    className={isHighlighted ? "bg-amber-50" : "hover:bg-slate-50/70"}
                  >
                    <td className="w-12 select-none border-r border-slate-100 px-3 text-right text-slate-400 tabular-nums align-top">
                      {lineNum}
                    </td>
                    <td className="whitespace-pre-wrap break-all px-4 text-slate-800">{line || " "}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : detail.binaryHeader ? (
          <div className="mx-auto max-w-5xl space-y-6 p-6">
            <dl className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4">
              <div>
                <dt className="text-xs text-slate-500">Format</dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-900">
                  {detail.binaryHeader.format}
                </dd>
              </div>
              {detail.binaryHeader.architecture && (
                <div>
                  <dt className="text-xs text-slate-500">Arsitektur</dt>
                  <dd className="mt-0.5 font-mono text-sm text-slate-900">
                    {detail.binaryHeader.architecture}
                  </dd>
                </div>
              )}
              {detail.binaryHeader.bits && (
                <div>
                  <dt className="text-xs text-slate-500">Bit / Endian</dt>
                  <dd className="mt-0.5 font-mono text-sm text-slate-900">
                    {detail.binaryHeader.bits} {detail.binaryHeader.endianness ?? ""}
                  </dd>
                </div>
              )}
              {detail.binaryHeader.entryPoint && (
                <div>
                  <dt className="text-xs text-slate-500">Entry Point</dt>
                  <dd className="mt-0.5 font-mono text-sm text-slate-900">
                    {detail.binaryHeader.entryPoint}
                  </dd>
                </div>
              )}
            </dl>

            {detail.nativeInspection && (
              <div className="space-y-6">
                <div className="border-t border-slate-200 pt-5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Analisis Native ({detail.nativeInspection.toolSummary})
                  </h3>
                  {detail.nativeInspection.soname && (
                    <p className="mt-1 font-mono text-xs text-slate-600">
                      SONAME: {detail.nativeInspection.soname}
                    </p>
                  )}
                  {detail.nativeInspection.warnings.length > 0 && (
                    <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      {detail.nativeInspection.warnings.join(" ")}
                    </p>
                  )}
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Library Dependensi / DT_NEEDED ({detail.nativeInspection.neededLibraries.length})
                    </h4>
                    <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                      {detail.nativeInspection.neededLibraries.length === 0 ? (
                        <p className="px-4 py-3 text-xs text-slate-500">
                          Tidak ada dependensi shared library tercatat.
                        </p>
                      ) : (
                        <ul className="divide-y divide-slate-100">
                          {detail.nativeInspection.neededLibraries.map((lib) => (
                            <li key={lib} className="px-4 py-1.5 font-mono text-xs text-slate-800">
                              {lib}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Simbol JNI ({detail.nativeInspection.jniSymbols.length})
                    </h4>
                    <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                      {detail.nativeInspection.jniSymbols.length === 0 ? (
                        <p className="px-4 py-3 text-xs text-slate-500">
                          Tidak ditemukan simbol Java_* atau JNI_OnLoad.
                        </p>
                      ) : (
                        <ul className="divide-y divide-slate-100">
                          {detail.nativeInspection.jniSymbols.map((sym) => (
                            <li
                              key={sym}
                              className="px-4 py-1.5 font-mono text-xs font-medium text-blue-800 break-all"
                            >
                              {sym}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>

                {detail.nativeInspection.sections.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Section ELF ({detail.nativeInspection.sections.length})
                    </h4>
                    <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full text-left font-mono text-xs">
                        <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-medium">Nama</th>
                            <th className="px-3 py-2 font-medium">Tipe</th>
                            <th className="px-3 py-2 font-medium">Flags</th>
                            <th className="px-3 py-2 text-right font-medium">Ukuran</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.nativeInspection.sections.map((sec, idx) => (
                            <tr key={`${sec.name}-${idx}`}>
                              <td className="px-3 py-1.5 font-medium text-slate-900">{sec.name}</td>
                              <td className="px-3 py-1.5 text-slate-600">{sec.type}</td>
                              <td className="px-3 py-1.5 text-slate-600">{sec.flags}</td>
                              <td className="px-3 py-1.5 text-right text-slate-800 tabular-nums">
                                {sec.size}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {detail.nativeInspection.symbols.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Simbol Dinamis Terbaca ({detail.nativeInspection.symbols.length})
                    </h4>
                    <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full text-left font-mono text-xs">
                        <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-medium">Simbol</th>
                            <th className="px-3 py-2 font-medium">Tipe</th>
                            <th className="px-3 py-2 font-medium">Bind</th>
                            <th className="px-3 py-2 text-right font-medium">Ukuran</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.nativeInspection.symbols.map((sym, idx) => (
                            <tr key={`${sym.name}-${idx}`}>
                              <td
                                className={`px-3 py-1.5 break-all ${
                                  sym.isJni ? "font-semibold text-blue-800" : "text-slate-800"
                                }`}
                              >
                                {sym.name}
                              </td>
                              <td className="px-3 py-1.5 text-slate-600">{sym.type}</td>
                              <td className="px-3 py-1.5 text-slate-600">{sym.bind}</td>
                              <td className="px-3 py-1.5 text-right text-slate-700 tabular-nums">
                                {sym.size}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div>
                  <h4 className="text-xs font-semibold text-slate-900">Disassembly (objdump)</h4>
                  <p className="mt-1 text-xs text-slate-600">
                    {detail.nativeInspection.disassemblyNote}
                  </p>
                  {detail.nativeInspection.disassemblyPreview && (
                    <pre className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs leading-5 text-slate-100">
                      {detail.nativeInspection.disassemblyPreview}
                    </pre>
                  )}
                </div>

                {detail.nativeInspection.strings.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      String Native Prioritas ({detail.nativeInspection.strings.length})
                    </h4>
                    <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                      <ul className="divide-y divide-slate-100">
                        {detail.nativeInspection.strings.map((s, idx) => (
                          <li
                            key={idx}
                            className="px-4 py-1.5 font-mono text-xs text-slate-700 break-all"
                          >
                            {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <h3 className="text-sm font-semibold text-slate-900">Pratinjau Hex (512 byte pertama)</h3>
              <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs leading-6 text-slate-100">
                {detail.binaryHeader.hexPreview}
              </pre>
            </div>

            {!detail.nativeInspection && detail.binaryHeader.extractedStrings.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  String Terbaca ({detail.binaryHeader.extractedStrings.length})
                </h3>
                <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                  <ul className="divide-y divide-slate-100">
                    {detail.binaryHeader.extractedStrings.map((s, idx) => (
                      <li key={idx} className="px-4 py-1.5 font-mono text-xs text-slate-700 break-all">
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-8 text-center text-sm text-slate-500">
            File ini terlalu besar untuk ditampilkan penuh di browser.
          </div>
        )}
      </div>
    </div>
  );
}
