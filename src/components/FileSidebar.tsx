import { useEffect, useMemo, useState } from "react";
import { FileCode, FileText, Folder, Loader2, Search, X } from "lucide-react";
import type { FileCategory, FileEntryMeta, TextSearchResult } from "../../shared/types";
import { searchSession } from "../api/client";
import { categoryLabel, formatBytes } from "../utils/format";

interface FileSidebarProps {
  sessionId: string;
  files: FileEntryMeta[];
  selectedPath: string | null;
  onSelectFile: (path: string, line?: number) => void;
}

const FILTER_OPTIONS: Array<{ value: "all" | FileCategory; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "manifest", label: "Manifest" },
  { value: "dex", label: "DEX" },
  { value: "code", label: "Kode" },
  { value: "config", label: "Config" },
  { value: "native", label: "Native" },
  { value: "resource", label: "Resource" },
];

export function FileSidebar({
  sessionId,
  files = [],
  selectedPath,
  onSelectFile,
}: FileSidebarProps) {
  const safeFiles = Array.isArray(files) ? files : [];
  const [mode, setMode] = useState<"files" | "search">("files");
  const [filterQuery, setFilterQuery] = useState("");
  const [category, setCategory] = useState<"all" | FileCategory>("all");

  const [contentQuery, setContentQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<TextSearchResult | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const filteredFiles = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return safeFiles.filter((f) => {
      if (category !== "all" && f.category !== category) return false;
      if (q && !f.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [safeFiles, category, filterQuery]);

  useEffect(() => {
    if (mode !== "search") return;
    const trimmed = contentQuery.trim();
    if (trimmed.length < 2) {
      setSearchResult(null);
      setSearchError(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await searchSession(sessionId, trimmed);
        setSearchResult(res);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : "Pencarian gagal.");
      } finally {
        setSearching(false);
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [sessionId, contentQuery, mode]);

  return (
    <aside className="flex h-full w-full flex-col border-r border-slate-200 bg-white lg:w-72 lg:shrink-0">
      <div className="border-b border-slate-200 px-3 pt-3 pb-2.5">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode("files")}
            className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === "files"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Daftar File
          </button>
          <button
            type="button"
            onClick={() => setMode("search")}
            className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === "search"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Cari Teks
          </button>
        </div>

        {mode === "files" ? (
          <>
            <div className="relative mt-2.5">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter nama file..."
                className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
              {filterQuery && (
                <button
                  type="button"
                  onClick={() => setFilterQuery("")}
                  aria-label="Hapus filter"
                  className="absolute top-2 right-2 cursor-pointer text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCategory(opt.value)}
                  className={`cursor-pointer rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    category === opt.value
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="relative mt-2.5">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={contentQuery}
              onChange={(e) => setContentQuery(e.target.value)}
              placeholder="Cari string, kelas, metode..."
              className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            {contentQuery && (
              <button
                type="button"
                onClick={() => setContentQuery("")}
                aria-label="Hapus pencarian"
                className="absolute top-2 right-2 cursor-pointer text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {mode === "files" ? (
          filteredFiles.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              Tidak ada file yang cocok dengan filter ini.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredFiles.map((file) => {
                const active = selectedPath === file.path;
                const Icon =
                  file.category === "code" || file.category === "dex"
                    ? FileCode
                    : file.directory
                      ? FileText
                      : Folder;
                return (
                  <li key={file.id}>
                    <button
                      type="button"
                      onClick={() => onSelectFile(file.path)}
                      className={`flex w-full cursor-pointer items-start gap-2 px-3 py-2 text-left transition-colors ${
                        active ? "bg-blue-50 text-blue-950" : "hover:bg-slate-50"
                      }`}
                    >
                      <Icon
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          active ? "text-blue-700" : "text-slate-400"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate font-mono text-xs ${
                            active ? "font-semibold text-blue-950" : "font-medium text-slate-800"
                          }`}
                        >
                          {file.name}
                        </p>
                        <p className="truncate text-xs text-slate-500 tabular-nums">
                          {categoryLabel(file.category)} · {formatBytes(file.size)}
                          {file.directory ? ` · ${file.directory}` : ""}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : searching ? (
          <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
            Mencari di seluruh paket...
          </div>
        ) : searchError ? (
          <div className="px-4 py-6 text-xs text-red-700">{searchError}</div>
        ) : contentQuery.trim().length < 2 ? (
          <div className="px-4 py-8 text-xs leading-relaxed text-slate-500">
            Ketik minimal 2 karakter untuk mencari di isi kode, nama file, kelas DEX, metode, dan
            string yang diekstrak.
          </div>
        ) : !searchResult || searchResult.hits.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500">
            Tidak ditemukan kecocokan untuk &ldquo;{contentQuery}&rdquo;.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            <li className="bg-slate-50 px-3 py-1.5 text-xs text-slate-500 tabular-nums">
              {searchResult.totalMatches} hasil ditemukan
            </li>
            {searchResult.hits.map((hit, idx) => (
              <li key={`${hit.path}-${hit.line}-${idx}`}>
                <button
                  type="button"
                  onClick={() => onSelectFile(hit.path, hit.line)}
                  className="w-full cursor-pointer px-3 py-2 text-left transition-colors hover:bg-slate-50"
                >
                  <p className="truncate font-mono text-xs font-medium text-blue-800 tabular-nums">
                    {hit.path}:{hit.line}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-xs text-slate-600">{hit.preview}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-slate-200 px-3 py-2 text-xs text-slate-500 tabular-nums">
        {mode === "files"
          ? `${filteredFiles.length.toLocaleString("id-ID")} dari ${safeFiles.length.toLocaleString("id-ID")} file`
          : "Pencarian lintas kode & DEX"}
      </div>
    </aside>
  );
}
