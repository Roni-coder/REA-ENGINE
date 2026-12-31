import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Circle,
  Home,
  Image as ImageIcon,
  Layers,
  List,
  RotateCcw,
  SearchCode,
  Square,
} from "lucide-react";
import type { EvidenceBasis, SimulatorModel, SimulatorScreen, SimulatorWidget } from "../../shared/types";
import { basisLabel } from "../utils/format";

interface SimulatorPanelProps {
  simulator: SimulatorModel;
  onOpenFile: (path: string) => void;
  onAskAi: (question: string) => void;
}

interface TraceEntry {
  id: string;
  time: string;
  action: string;
  screenTitle: string;
  activityName: string;
  sourceFile: string;
  basis: EvidenceBasis;
  codeHandlers: string[];
  networkEndpoints: string[];
  linkedFiles: string[];
  navigatedTo?: string;
}

function formatNow(): string {
  return new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function SimulatorPanel({
  simulator,
  onOpenFile,
  onAskAi,
}: SimulatorPanelProps) {
  const safeScreens = Array.isArray(simulator?.screens) ? simulator.screens : [];
  const launcherId =
    safeScreens.find((s) => s.isLauncher)?.id ?? safeScreens[0]?.id ?? "";

  const [currentScreenId, setCurrentScreenId] = useState<string>(launcherId);
  const [navStack, setNavStack] = useState<string[]>([]);
  const [activeWidgetId, setActiveWidgetId] = useState<string | null>(null);
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [switchValues, setSwitchValues] = useState<Record<string, boolean>>({});
  const [trace, setTrace] = useState<TraceEntry[]>(() => {
    const first = safeScreens.find((s) => s.id === launcherId);
    if (!first) return [];
    return [
      {
        id: "init",
        time: formatNow(),
        action: `Membuka layar awal: ${first.title}`,
        screenTitle: first.title,
        activityName: first.activityName,
        sourceFile: first.layoutFile ?? first.sourceFile ?? "",
        basis: first.basis,
        codeHandlers: first.lifecycleMethods.slice(0, 4),
        networkEndpoints: first.relatedEndpoints.slice(0, 3),
        linkedFiles: first.relatedFiles.slice(0, 4),
      },
    ];
  });

  const currentScreen = useMemo<SimulatorScreen | null>(
    () => safeScreens.find((s) => s.id === currentScreenId) ?? safeScreens[0] ?? null,
    [safeScreens, currentScreenId],
  );

  const appendTrace = (entry: Omit<TraceEntry, "id" | "time">) => {
    setTrace((prev) =>
      [
        {
          ...entry,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          time: formatNow(),
        },
        ...prev,
      ].slice(0, 40),
    );
  };

  const navigateTo = (targetId: string, reason?: string) => {
    const target = safeScreens.find((s) => s.id === targetId);
    if (!target || target.id === currentScreen?.id) return;
    if (currentScreen) {
      setNavStack((prev) => [...prev.slice(-10), currentScreen.id]);
    }
    setCurrentScreenId(target.id);
    setActiveWidgetId(null);
    appendTrace({
      action: reason ?? `Pindah ke layar: ${target.title}`,
      screenTitle: target.title,
      activityName: target.activityName,
      sourceFile: target.layoutFile ?? target.sourceFile ?? "",
      basis: target.basis,
      codeHandlers: target.lifecycleMethods.slice(0, 4),
      networkEndpoints: target.relatedEndpoints.slice(0, 3),
      linkedFiles: target.relatedFiles.slice(0, 4),
      navigatedTo: target.title,
    });
  };

  const goBack = () => {
    if (navStack.length === 0) return;
    const nextStack = [...navStack];
    const prevId = nextStack.pop()!;
    setNavStack(nextStack);
    setCurrentScreenId(prevId);
    const prevScreen = safeScreens.find((s) => s.id === prevId);
    if (prevScreen) {
      appendTrace({
        action: `Tombol Kembali → ${prevScreen.title}`,
        screenTitle: prevScreen.title,
        activityName: prevScreen.activityName,
        sourceFile: prevScreen.layoutFile ?? prevScreen.sourceFile ?? "",
        basis: prevScreen.basis,
        codeHandlers: [`${prevScreen.title}.onBackPressed()`, ...prevScreen.lifecycleMethods.slice(0, 2)],
        networkEndpoints: [],
        linkedFiles: prevScreen.relatedFiles.slice(0, 3),
      });
    }
  };

  const goHome = () => {
    if (!launcherId || launcherId === currentScreen?.id) return;
    navigateTo(launcherId, "Tombol Home → kembali ke layar utama");
  };

  const handleWidgetInteract = (widget: SimulatorWidget) => {
    if (!currentScreen) return;
    setActiveWidgetId(widget.id);

    if (widget.widgetType === "switch") {
      const next = !switchValues[widget.id];
      setSwitchValues((prev) => ({ ...prev, [widget.id]: next }));
      appendTrace({
        action: `Toggle "${widget.label}" → ${next ? "AKTIF" : "NONAKTIF"}`,
        screenTitle: currentScreen.title,
        activityName: currentScreen.activityName,
        sourceFile: widget.sourceFile,
        basis: widget.basis,
        codeHandlers: widget.codeHandlers,
        networkEndpoints: widget.networkEndpoints,
        linkedFiles: widget.linkedFiles,
      });
      return;
    }

    const targetScreen = widget.targetScreenId
      ? safeScreens.find((s) => s.id === widget.targetScreenId)
      : undefined;

    appendTrace({
      action:
        widget.widgetType === "button"
          ? `Klik tombol "${widget.label}"`
          : widget.widgetType === "nav"
            ? `Klik menu "${widget.label}"`
            : `Interaksi "${widget.label}" (${widget.rawTag})`,
      screenTitle: currentScreen.title,
      activityName: currentScreen.activityName,
      sourceFile: widget.sourceFile,
      basis: widget.basis,
      codeHandlers: widget.codeHandlers.length > 0 ? widget.codeHandlers : currentScreen.lifecycleMethods.slice(0, 2),
      networkEndpoints: widget.networkEndpoints,
      linkedFiles: widget.linkedFiles.length > 0 ? widget.linkedFiles : currentScreen.relatedFiles.slice(0, 3),
      navigatedTo: targetScreen?.title,
    });

    if (targetScreen) {
      if (currentScreen) {
        setNavStack((prev) => [...prev.slice(-10), currentScreen.id]);
      }
      setCurrentScreenId(targetScreen.id);
    }
  };

  const handleReset = () => {
    setNavStack([]);
    setCurrentScreenId(launcherId);
    setActiveWidgetId(null);
    setInputValues({});
    setSwitchValues({});
    const first = safeScreens.find((s) => s.id === launcherId);
    setTrace(
      first
        ? [
            {
              id: `reset-${Date.now()}`,
              time: formatNow(),
              action: `Simulasi direset ke layar awal: ${first.title}`,
              screenTitle: first.title,
              activityName: first.activityName,
              sourceFile: first.layoutFile ?? first.sourceFile ?? "",
              basis: first.basis,
              codeHandlers: first.lifecycleMethods.slice(0, 4),
              networkEndpoints: first.relatedEndpoints.slice(0, 3),
              linkedFiles: first.relatedFiles.slice(0, 4),
            },
          ]
        : [],
    );
  };

  if (safeScreens.length === 0 || !currentScreen) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-12">
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-base font-semibold text-slate-900">
            Belum ada tampilan layar yang dapat disimulasikan
          </p>
          <p className="mt-1.5 text-sm text-slate-500">
            {simulator?.note ||
              "Unggah file APK yang memiliki AndroidManifest.xml / layout XML atau arsip proyek UI untuk melihat simulasi layar interaktif."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            {simulator.kind === "android" ? "Simulasi Struktural APK" : "Simulasi Komponen UI"} ·{" "}
            {safeScreens.length} layar · {simulator.packageName ?? simulator.appName}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Pratinjau Interaktif {simulator.appName}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{simulator.note}</p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Simulasi
        </button>
      </div>

      <div className="grid gap-8 lg:grid-cols-12">
        <div className="flex flex-col items-center lg:col-span-5">
          <div className="w-full max-w-[330px] rounded-[2.25rem] border-[6px] border-slate-900 bg-slate-900 p-1.5 shadow-xl">
            <div className="overflow-hidden rounded-[1.8rem] bg-white">
              <div className="flex items-center justify-between bg-slate-900 px-5 py-1.5 text-[11px] font-medium text-slate-100 tabular-nums">
                <span>09:41</span>
                <span className="h-1.5 w-14 rounded-full bg-slate-700" />
                <span>Wi-Fi</span>
              </div>

              <div className="flex items-center gap-2 border-b border-slate-200 bg-blue-700 px-3 py-3 text-white">
                {navStack.length > 0 ? (
                  <button
                    type="button"
                    aria-label="Kembali ke layar sebelumnya"
                    onClick={goBack}
                    className="cursor-pointer rounded p-1 hover:bg-blue-600"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                ) : (
                  <Layers className="h-4 w-4 shrink-0 text-blue-200" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold leading-tight">
                    {currentScreen.title}
                  </p>
                  <p className="truncate font-mono text-[10px] text-blue-100">
                    {currentScreen.activityName}
                  </p>
                </div>
              </div>

              <div className="flex h-[430px] flex-col gap-3 overflow-y-auto bg-slate-50 p-4">
                {currentScreen.widgets.map((w) => {
                  const selected = activeWidgetId === w.id;
                  if (w.widgetType === "input") {
                    return (
                      <label
                        key={w.id}
                        className={`block rounded-lg border bg-white px-3 py-2 transition-colors ${
                          selected ? "border-blue-600 ring-2 ring-blue-100" : "border-slate-200"
                        }`}
                      >
                        <span className="block text-[10px] font-medium text-slate-500">
                          {w.label}
                          {w.androidId ? ` · @id/${w.androidId}` : ""}
                        </span>
                        <input
                          type={/pass|sandi/i.test(w.label) ? "password" : "text"}
                          value={inputValues[w.id] ?? ""}
                          placeholder={w.hint ?? `Ketik ${w.label.toLowerCase()}...`}
                          onFocus={() => handleWidgetInteract(w)}
                          onChange={(e) =>
                            setInputValues((prev) => ({ ...prev, [w.id]: e.target.value }))
                          }
                          className="mt-0.5 w-full text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                        />
                      </label>
                    );
                  }

                  if (w.widgetType === "button") {
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => handleWidgetInteract(w)}
                        className={`w-full cursor-pointer rounded-lg px-4 py-2.5 text-center text-xs font-semibold transition-all active:scale-[0.98] ${
                          selected
                            ? "bg-blue-800 text-white ring-2 ring-blue-200"
                            : "bg-blue-700 text-white hover:bg-blue-800"
                        }`}
                      >
                        {w.label}
                        {w.targetScreenId ? " →" : ""}
                      </button>
                    );
                  }

                  if (w.widgetType === "switch") {
                    const checked = Boolean(switchValues[w.id]);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => handleWidgetInteract(w)}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-lg border bg-white px-3 py-2.5 text-left ${
                          selected ? "border-blue-600" : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <span className="truncate text-xs font-medium text-slate-800">
                          {w.label}
                        </span>
                        <span
                          className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                            checked ? "justify-end bg-blue-700" : "justify-start bg-slate-300"
                          }`}
                        >
                          <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
                        </span>
                      </button>
                    );
                  }

                  if (w.widgetType === "image") {
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => handleWidgetInteract(w)}
                        className={`flex w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed bg-slate-100 py-6 text-slate-500 transition-colors hover:bg-slate-200/70 ${
                          selected ? "border-blue-600" : "border-slate-300"
                        }`}
                      >
                        <ImageIcon className="h-5 w-5" />
                        <span className="text-[11px] font-medium">{w.label}</span>
                      </button>
                    );
                  }

                  if (w.widgetType === "list") {
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => handleWidgetInteract(w)}
                        className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg border bg-white px-3 py-3 text-left hover:bg-slate-50 ${
                          selected ? "border-blue-600" : "border-slate-200"
                        }`}
                      >
                        <List className="h-4 w-4 shrink-0 text-slate-400" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-slate-900">{w.label}</p>
                          <p className="truncate font-mono text-[10px] text-slate-500">
                            {w.rawTag}
                            {w.networkEndpoints.length > 0 ? " · terhubung ke API" : ""}
                          </p>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    );
                  }

                  if (w.widgetType === "nav") {
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => handleWidgetInteract(w)}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-lg border bg-slate-900 px-3 py-2 text-xs font-medium text-white ${
                          selected ? "ring-2 ring-blue-300" : ""
                        }`}
                      >
                        <span className="truncate">{w.label}</span>
                        <span className="font-mono text-[10px] text-slate-300">{w.rawTag}</span>
                      </button>
                    );
                  }

                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => handleWidgetInteract(w)}
                      className={`w-full cursor-pointer rounded-md border px-3 py-2 text-left text-xs leading-relaxed transition-colors ${
                        selected
                          ? "border-blue-500 bg-blue-50 text-blue-950"
                          : "border-transparent bg-transparent text-slate-800 hover:bg-white hover:border-slate-200"
                      }`}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-around border-t border-slate-200 bg-white py-2.5 text-slate-600">
                <button
                  type="button"
                  aria-label="Kembali"
                  disabled={navStack.length === 0}
                  onClick={goBack}
                  className="cursor-pointer rounded p-1 hover:bg-slate-100 disabled:opacity-30"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Layar Utama"
                  onClick={goHome}
                  className="cursor-pointer rounded p-1 hover:bg-slate-100"
                >
                  <Circle className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Daftar Layar"
                  onClick={() => {
                    const idx = safeScreens.findIndex((s) => s.id === currentScreen.id);
                    const next = safeScreens[(idx + 1) % safeScreens.length];
                    if (next) navigateTo(next.id, `Ganti cepat layar → ${next.title}`);
                  }}
                  className="cursor-pointer rounded p-1 hover:bg-slate-100"
                >
                  <Square className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <p className="mt-3 text-center text-xs text-slate-500">
            Klik tombol, menu, atau input di dalam layar ponsel untuk melacak kode yang berjalan.
          </p>
        </div>

        <div className="space-y-6 lg:col-span-7">
          <section>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Daftar Layar / Activity ({safeScreens.length})
              </h2>
              {currentScreen.isLauncher && (
                <span className="inline-flex items-center gap-1 text-xs text-blue-700">
                  <Home className="h-3.5 w-3.5" />
                  Launcher aktif
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {safeScreens.map((s) => {
                const active = s.id === currentScreen.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => navigateTo(s.id)}
                    className={`cursor-pointer rounded-lg border px-3 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? "border-blue-700 bg-blue-700 font-medium text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {s.title}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Jejak Kode yang Berjalan ({trace.length})
              </h2>
              <button
                type="button"
                onClick={() =>
                  onAskAi(
                    `Jelaskan secara detail alur kode yang berjalan saat pengguna membuka layar ${currentScreen.activityName} dan berinteraksi dengan komponen utamanya.`,
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-900"
              >
                <SearchCode className="h-3.5 w-3.5" />
                Tanya AI Layar Ini
              </button>
            </div>

            <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
              {trace.map((item, idx) => (
                <div
                  key={item.id}
                  className={`rounded-xl border bg-white p-4 space-y-2.5 ${
                    idx === 0 ? "border-blue-300" : "border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{item.action}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {item.time} · {basisLabel(item.basis)} ·{" "}
                        <span className="font-mono">{item.activityName}</span>
                      </p>
                    </div>
                    {item.navigatedTo && (
                      <span className="text-xs font-medium text-blue-700">
                        → {item.navigatedTo}
                      </span>
                    )}
                  </div>

                  {item.codeHandlers.length > 0 && (
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">
                        Metode / Kelas Terkait
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-slate-800 break-words">
                        {item.codeHandlers.join("  ·  ")}
                      </p>
                    </div>
                  )}

                  {item.networkEndpoints.length > 0 && (
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">
                        Endpoint / Komunikasi Server
                      </p>
                      <ul className="mt-0.5 space-y-0.5 font-mono text-xs text-blue-800 break-all">
                        {item.networkEndpoints.map((ep, i) => (
                          <li key={i}>{ep}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {item.linkedFiles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2">
                      {item.linkedFiles.map((filePath) => (
                        <button
                          key={filePath}
                          type="button"
                          onClick={() => onOpenFile(filePath)}
                          className="inline-flex cursor-pointer items-center gap-1 font-mono text-xs text-blue-700 hover:text-blue-900"
                        >
                          {filePath}
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
