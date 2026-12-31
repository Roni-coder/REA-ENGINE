import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Loader2, Search, SearchCode } from "lucide-react";
import type { AiSearchResult } from "../../shared/types";
import { requestAiCodeSearch } from "../api/client";
import { basisLabel } from "../utils/format";

interface AiFinderPanelProps {
  sessionId: string;
  isAndroidPackage: boolean;
  initialQuery: string | null;
  onClearInitialQuery: () => void;
  onOpenFileAtLine: (path: string, lineStart: number, lineEnd: number) => void;
  onBusyChange?: (busy: boolean) => void;
}

export function AiFinderPanel({
  sessionId,
  isAndroidPackage,
  initialQuery,
  onClearInitialQuery,
  onOpenFileAtLine,
  onBusyChange,
}: AiFinderPanelProps) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiSearchResult | null>(null);
  const [history, setHistory] = useState<AiSearchResult[]>([]);

  const examples = isAndroidPackage
    ? [
        "Di mana titik masuk utama dan layar pertama aplikasi ini?",
        "Bagian mana yang mengatur koneksi jaringan atau URL API?",
        "Izin perangkat apa saja yang diminta dan di file mana didefinisikan?",
        "Kelas DEX mana saja yang kemungkinan menangani login atau autentikasi?",
      ]
    : [
        "Di mana alur eksekusi utama aplikasi ini dimulai?",
        "Bagian kode mana yang mengatur tampilan antarmuka utama?",
        "Di file mana URL API atau konfigurasi utama didefinisikan?",
        "Kalau saya ingin mengubah aturan validasi data, file mana yang harus diedit?",
      ];

  const runSearch = async (text: string) => {
    const clean = text.trim();
    if (clean.length < 2) return;
    setLoading(true);
    setError(null);
    setQuery(clean);
    try {
      const data = await requestAiCodeSearch(sessionId, clean);
      setResult(data);
      setHistory((prev) => [data, ...prev.filter((h) => h.query !== data.query)].slice(0, 6));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pencarian kode AI gagal.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    onBusyChange?.(loading);
  }, [loading, onBusyChange]);

  useEffect(() => {
    return () => {
      onBusyChange?.(false);
    };
  }, [onBusyChange]);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      onClearInitialQuery();
    }
  }, [initialQuery, onClearInitialQuery]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Cari Kode & Panduan Perubahan dengan AI
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Jelaskan fitur atau perubahan yang Anda inginkan. AI akan memindai file, manifest, serta
          struktur kelas/metode yang diekstrak backend untuk menunjuk lokasi kode paling relevan.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Contoh: Di mana kode yang mengatur base URL API atau warna tema utama?"
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading || query.trim().length < 2}
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Mencari...
              </>
            ) : (
              <>
                <SearchCode className="h-4 w-4" />
                Cari Bagian Kode
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {examples.map((sample) => (
            <button
              key={sample}
              type="button"
              disabled={loading}
              onClick={() => void runSearch(sample)}
              className="cursor-pointer rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
            >
              {sample}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {loading && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
            Mencocokkan pertanyaan dengan kode, manifest, dan indeks DEX...
          </div>
          <div className="h-3 w-4/5 animate-pulse rounded bg-slate-100" />
          <div className="h-3 w-3/5 animate-pulse rounded bg-slate-100" />
          <div className="h-24 w-full animate-pulse rounded bg-slate-50" />
        </div>
      )}

      {!loading && result && (
        <section className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <p className="text-xs text-slate-500">
              Pertanyaan: <span className="font-medium text-slate-800">{result.query}</span>
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-900">{result.answer}</p>
            {result.workflowImpact && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <h2 className="text-xs font-semibold text-slate-900">Dampak ke Alur Kerja</h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  {result.workflowImpact}
                </p>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Lokasi Kode Terkait ({result.matches.length})
            </h2>
            {result.matches.length === 0 ? (
              <p className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
                Tidak ada lokasi file spesifik yang dapat dipastikan dari bukti yang tersedia.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {result.matches.map((match, idx) => (
                  <div key={`${match.path}-${match.lineStart}-${idx}`} className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-semibold text-blue-800 break-all">
                          {match.path}:{match.lineStart}
                          {match.lineEnd > match.lineStart ? `–${match.lineEnd}` : ""}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {basisLabel(match.basis)}
                          {match.symbol ? ` · ${match.symbol}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenFileAtLine(match.path, match.lineStart, match.lineEnd)}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        Buka di Inspektor
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <p className="mt-3 text-sm leading-relaxed text-slate-700">{match.reason}</p>

                    {match.howToModify && (
                      <p className="mt-2 text-xs leading-relaxed text-slate-600">
                        <span className="font-semibold text-slate-900">Cara mengubah:</span>{" "}
                        {match.howToModify}
                      </p>
                    )}

                    {match.snippet && (
                      <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-3 text-xs leading-5 text-slate-100">
                        {match.snippet}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {result.followUpSuggestions.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-slate-700">Pertanyaan Lanjutan</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {result.followUpSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void runSearch(s)}
                    className="cursor-pointer rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {result.limitations.length > 0 && (
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-xs font-semibold text-slate-700">Keterbatasan</h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-slate-500">
                {result.limitations.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {history.length > 1 && (
        <section className="border-t border-slate-200 pt-6">
          <h2 className="text-xs font-semibold text-slate-700">Riwayat Pencarian AI</h2>
          <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {history.map((item) => (
              <li key={item.query}>
                <button
                  type="button"
                  onClick={() => setResult(item)}
                  className="flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-slate-50"
                >
                  <span className="truncate text-xs font-medium text-slate-800">{item.query}</span>
                  <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                    {item.matches.length} hasil
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
