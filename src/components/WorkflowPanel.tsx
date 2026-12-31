import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, GitBranch, Loader2 } from "lucide-react";
import type { WorkflowMap, WorkflowNode } from "../../shared/types";
import { basisLabel, workflowCategoryLabel } from "../utils/format";

interface WorkflowPanelProps {
  workflow: WorkflowMap;
  isGeneratingAi: boolean;
  aiError: string | null;
  isActive?: boolean;
  onGenerateAiWorkflow: () => void;
  onOpenFile: (path: string) => void;
}

const STAGE_TITLES = [
  "01. Titik Masuk",
  "02. Antarmuka & Layar",
  "03. Logika & Proses Inti",
  "04. Jaringan, Native & Izin",
];

interface EdgeLine {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  highlighted: boolean;
}

export function WorkflowPanel({
  workflow,
  isGeneratingAi,
  aiError,
  isActive = true,
  onGenerateAiWorkflow,
  onOpenFile,
}: WorkflowPanelProps) {
  const safeNodes = Array.isArray(workflow?.nodes) ? workflow.nodes : [];
  const safeEdges = Array.isArray(workflow?.edges) ? workflow.edges : [];
  const safeGuide = Array.isArray(workflow?.modificationGuide) ? workflow.modificationGuide : [];

  const [selectedId, setSelectedId] = useState<string | null>(safeNodes[0]?.id ?? null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [lines, setLines] = useState<EdgeLine[]>([]);

  useEffect(() => {
    setSelectedId((prev) =>
      prev && safeNodes.some((n) => n.id === prev) ? prev : (safeNodes[0]?.id ?? null),
    );
  }, [workflow]);

  const stages = useMemo(() => {
    const grouped: WorkflowNode[][] = [[], [], [], []];
    for (const n of safeNodes) {
      const s = Math.max(0, Math.min(3, n.stage ?? 0));
      grouped[s].push(n);
    }
    return grouped;
  }, [safeNodes]);

  const selectedNode = useMemo(
    () => safeNodes.find((n) => n.id === selectedId) ?? null,
    [safeNodes, selectedId],
  );

  useEffect(() => {
    const updateLines = () => {
      const container = canvasRef.current;
      if (!container) return;
      const base = container.getBoundingClientRect();
      const next: EdgeLine[] = [];
      for (const edge of safeEdges) {
        const fromEl = nodeRefs.current.get(edge.from);
        const toEl = nodeRefs.current.get(edge.to);
        if (!fromEl || !toEl) continue;
        const fr = fromEl.getBoundingClientRect();
        const tr = toEl.getBoundingClientRect();
        const x1 = fr.right - base.left;
        const y1 = fr.top + fr.height / 2 - base.top;
        const x2 = tr.left - base.left;
        const y2 = tr.top + tr.height / 2 - base.top;
        const highlighted = selectedId === edge.from || selectedId === edge.to;
        next.push({
          key: `${edge.from}-${edge.to}-${edge.label}`,
          x1,
          y1,
          x2,
          y2,
          label: edge.label,
          highlighted,
        });
      }
      setLines(next);
    };

    const raf = requestAnimationFrame(updateLines);
    window.addEventListener("resize", updateLines);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", updateLines);
    };
  }, [workflow, selectedId, isActive]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            Sumber pemetaan: {workflow.source === "ai" ? "Analisis AI (Gemini)" : "Struktur Statis Backend"} · Titik masuk:{" "}
            <span className="font-mono text-slate-700">{workflow.entryPoint}</span>
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Alur Kerja {workflow.appTitle}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">{workflow.summary}</p>
        </div>

        <button
          type="button"
          disabled={isGeneratingAi}
          onClick={onGenerateAiWorkflow}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          {isGeneratingAi ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Menyusun Alur dengan AI...
            </>
          ) : (
            <>
              <GitBranch className="h-4 w-4" />
              {workflow.source === "ai" ? "Perbarui Analisis AI" : "Analisis Alur dengan AI"}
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

      {safeNodes.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
          Belum ada node alur kerja yang terdeteksi. Coba jalankan Analisis Alur dengan AI.
        </div>
      ) : (
        <div ref={canvasRef} className="relative overflow-x-auto rounded-xl border border-slate-200 bg-white p-6">
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 hidden h-full w-full lg:block"
          >
            {lines.map((line) => {
              const midX = (line.x1 + line.x2) / 2;
              const d = `M ${line.x1} ${line.y1} C ${midX} ${line.y1}, ${midX} ${line.y2}, ${line.x2} ${line.y2}`;
              return (
                <path
                  key={line.key}
                  d={d}
                  fill="none"
                  stroke={line.highlighted ? "#1d4ed8" : "#cbd5e1"}
                  strokeWidth={line.highlighted ? 2 : 1.5}
                />
              );
            })}
          </svg>

          <div className="relative z-10 grid min-w-[780px] grid-cols-4 gap-6">
            {stages.map((nodes, stageIdx) => (
              <div key={stageIdx} className="flex flex-col gap-3">
                <h2 className="border-b border-slate-100 pb-2 text-xs font-semibold text-slate-500">
                  {STAGE_TITLES[stageIdx]}
                </h2>
                {nodes.length === 0 ? (
                  <p className="py-4 text-xs text-slate-400">Tidak ada modul di tahap ini.</p>
                ) : (
                  nodes.map((node) => {
                    const active = node.id === selectedId;
                    return (
                      <button
                        key={node.id}
                        ref={(el) => {
                          if (el) nodeRefs.current.set(node.id, el);
                          else nodeRefs.current.delete(node.id);
                        }}
                        type="button"
                        onClick={() => setSelectedId(node.id)}
                        className={`cursor-pointer rounded-lg border p-3.5 text-left transition-colors ${
                          active
                            ? "border-blue-600 bg-blue-50/70"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <p className="text-xs text-slate-500">
                          {workflowCategoryLabel(node.category)} · {basisLabel(node.basis)}
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-900">{node.title}</p>
                        <p className="mt-0.5 text-xs text-slate-600">{node.role}</p>
                        <p className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
                          {node.files.length} file terkait
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {selectedNode && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">
                {workflowCategoryLabel(selectedNode.category)} · Dasar bukti:{" "}
                {basisLabel(selectedNode.basis)}
              </p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">{selectedNode.title}</h2>
              <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-700">
                {selectedNode.summary}
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-6 border-t border-slate-100 pt-5 md:grid-cols-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-900">Bagian yang Dapat Diubah</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {selectedNode.editableHint}
              </p>
              {selectedNode.symbols.length > 0 && (
                <div className="mt-4">
                  <h4 className="text-xs font-semibold text-slate-900">Simbol & Kelas Utama</h4>
                  <p className="mt-1 font-mono text-xs leading-relaxed text-slate-600 break-words">
                    {selectedNode.symbols.join(" · ")}
                  </p>
                </div>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-900">
                File Terkait ({selectedNode.files.length})
              </h3>
              {selectedNode.files.length === 0 ? (
                <p className="mt-1.5 text-xs text-slate-500">Tidak ada file langsung tercatat.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200">
                  {selectedNode.files.map((filePath) => (
                    <li key={filePath}>
                      <button
                        type="button"
                        onClick={() => onOpenFile(filePath)}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <span className="truncate font-mono text-xs text-blue-800">{filePath}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}

      {safeGuide.length > 0 && (
        <section className="space-y-3 border-t border-slate-200 pt-6">
          <h2 className="text-base font-semibold text-slate-900">Panduan Modifikasi Utama</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {safeGuide.map((item, idx) => (
              <div key={idx} className="rounded-lg border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-semibold text-slate-900">{item.goal}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.explanation}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {item.targetFiles.map((path) => (
                    <button
                      key={path}
                      type="button"
                      onClick={() => onOpenFile(path)}
                      className="cursor-pointer font-mono text-xs text-blue-700 underline decoration-blue-200 underline-offset-2 hover:text-blue-900"
                    >
                      {path}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
