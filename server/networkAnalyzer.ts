import { randomUUID } from "node:crypto";
import type {
  CallChainFlow,
  DexSummary,
  DynamicCaptureReport,
  DynamicRequestEntry,
  ManifestSummary,
  NetworkDomainStat,
  NetworkLibraryMatch,
  NetworkReconciliationItem,
  StaticEndpointItem,
  StaticNetworkProfile,
} from "../shared/types.js";
import type { StoredFile } from "./analyzer.js";

interface LibraryRule {
  name: string;
  category: NetworkLibraryMatch["category"];
  description: string;
  pattern: RegExp;
}

const LIBRARY_RULES: LibraryRule[] = [
  {
    name: "OkHttp",
    category: "http",
    description: "Klien HTTP/2 Android & JVM populer untuk request REST, interceptor, dan koneksi pool.",
    pattern: /\bokhttp3?\b|OkHttpClient|Request\.Builder/i,
  },
  {
    name: "Retrofit",
    category: "http",
    description: "Wrapper REST deklaratif di atas OkHttp berbasis anotasi (@GET, @POST, @PUT, @DELETE).",
    pattern: /\bretrofit2?\b|Retrofit\.Builder|@GET\(|@POST\(/i,
  },
  {
    name: "HttpURLConnection",
    category: "http",
    description: "API HTTP bawaan Android/Java (java.net.HttpURLConnection / HttpsURLConnection).",
    pattern: /HttpURLConnection|HttpsURLConnection/i,
  },
  {
    name: "Volley",
    category: "http",
    description: "Library antrean request HTTP ringan resmi Android.",
    pattern: /com\.android\.volley|RequestQueue|StringRequest/i,
  },
  {
    name: "Ktor Client",
    category: "http",
    description: "Klien HTTP asinkron Kotlin Multiplatform (io.ktor.client).",
    pattern: /io\.ktor\.client|HttpClientEngine/i,
  },
  {
    name: "Cronet",
    category: "http",
    description: "Stack jaringan Chromium/QUIC pada Android.",
    pattern: /org\.chromium\.net|CronetEngine/i,
  },
  {
    name: "WebSocket",
    category: "websocket",
    description: "Komunikasi dua arah real-time melalui protokol ws:// atau wss://.",
    pattern: /\bWebSocket\b|WebSocketListener|newWebSocket|wss?:\/\//i,
  },
  {
    name: "Socket.IO",
    category: "websocket",
    description: "Klien event-based real-time Socket.IO.",
    pattern: /io\.socket|socket\.io-client|socket\.io/i,
  },
  {
    name: "gRPC",
    category: "grpc",
    description: "Komunikasi RPC biner HTTP/2 berbasis Protocol Buffers.",
    pattern: /io\.grpc|ManagedChannel|GrpcClient/i,
  },
  {
    name: "Apollo / GraphQL",
    category: "graphql",
    description: "Klien GraphQL (query/mutation/subscription).",
    pattern: /com\.apollographql|ApolloClient|\/graphql\b/i,
  },
  {
    name: "Axios",
    category: "http",
    description: "Klien HTTP JavaScript/TypeScript untuk aplikasi web, React Native, atau Electron.",
    pattern: /\baxios\b|axios\.create/i,
  },
  {
    name: "Fetch API",
    category: "http",
    description: "API fetch standar browser/React Native/Node.js untuk request HTTP.",
    pattern: /\bfetch\s*\(|XMLHttpRequest/i,
  },
  {
    name: "Firebase",
    category: "sdk",
    description: "SDK Firebase (Auth, Firestore, Realtime DB, Messaging, atau Analytics).",
    pattern: /com\.google\.firebase|firebaseio\.com|firestore\.googleapis\.com/i,
  },
];

const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
]);

function safeParseUrl(raw: string): { host: string; path: string } | null {
  try {
    const parsed = new URL(raw);
    if (!["http:", "https:", "ws:", "wss:"].includes(parsed.protocol)) return null;
    return {
      host: parsed.host.toLowerCase(),
      path: `${parsed.pathname || "/"}${parsed.search || ""}`,
    };
  } catch {
    return null;
  }
}

function normalizePathTemplate(rawPath: string): string {
  const withoutQuery = rawPath.split("?")[0] || "/";
  return withoutQuery
    .split("/")
    .map((seg) => {
      if (!seg) return "";
      if (/^\d+$/.test(seg)) return ":id";
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) {
        return ":uuid";
      }
      if (/^[0-9a-f]{24,}$/i.test(seg)) return ":token";
      return seg;
    })
    .join("/");
}

function inferMethodHint(content: string, url: string): string | undefined {
  if (!content) return undefined;
  const idx = content.indexOf(url);
  if (idx < 0) return undefined;
  const windowText = content.slice(Math.max(0, idx - 120), Math.min(content.length, idx + url.length + 120));
  const match = windowText.match(/\b(GET|POST|PUT|DELETE|PATCH|HEAD)\b/);
  return match ? match[1] : undefined;
}

function mapSourceKind(file: StoredFile): StaticEndpointItem["sourceKind"] {
  if (file.category === "dex") return "dex";
  if (file.category === "manifest") return "manifest";
  if (file.category === "native") return "native";
  if (file.category === "config") return "config";
  return "code";
}

function isNoiseHost(host: string): boolean {
  return (
    host === "schemas.android.com" ||
    host === "www.w3.org" ||
    host === "xml.apache.org" ||
    host === "ns.adobe.com" ||
    host === "purl.org" ||
    host === "javax.xml.stream"
  );
}

export function buildStaticNetworkProfile(
  files: StoredFile[],
  dexSummaries: DexSummary[],
  manifest: ManifestSummary | null,
): StaticNetworkProfile {
  const libHits = new Map<string, { rule: LibraryRule; sources: Set<string>; count: number }>();
  const registerLib = (rule: LibraryRule, source: string) => {
    const entry = libHits.get(rule.name) ?? { rule, sources: new Set<string>(), count: 0 };
    entry.count += 1;
    if (entry.sources.size < 8) entry.sources.add(source);
    libHits.set(rule.name, entry);
  };

  const endpointMap = new Map<string, StaticEndpointItem>();
  const addEndpoint = (url: string, file: StoredFile, methodHint?: string) => {
    const clean = url.replace(/[),.;'"`\\]+$/, "");
    const parsed = safeParseUrl(clean);
    if (!parsed || isNoiseHost(parsed.host)) return;
    const key = `${clean}::${file.path}`;
    const existing = endpointMap.get(key);
    if (existing) {
      if (!existing.methodHint && methodHint) {
        existing.methodHint = methodHint;
      }
      return;
    }
    if (endpointMap.size >= 250) return;
    endpointMap.set(key, {
      url: clean,
      host: parsed.host,
      path: parsed.path,
      sourceFile: file.path,
      sourceKind: mapSourceKind(file),
      methodHint,
    });
  };

  for (const file of files) {
    if (file.hasTextContent && file.content) {
      for (const rule of LIBRARY_RULES) {
        if (rule.pattern.test(file.content)) {
          registerLib(rule, file.path);
        }
      }
      for (const url of file.urls) {
        addEndpoint(url, file, inferMethodHint(file.content, url));
      }
      for (const m of file.content.matchAll(
        /@(GET|POST|PUT|DELETE|PATCH)\s*\(\s*["']([^"']{1,160})["']\s*\)/g,
      )) {
        const target = m[2].trim();
        if (/^(?:https?|wss?):\/\//i.test(target)) {
          addEndpoint(target, file, m[1]);
          continue;
        }
        const relKey = `rel::${m[1]}::${target}::${file.path}`;
        if (!endpointMap.has(relKey) && endpointMap.size < 250) {
          endpointMap.set(relKey, {
            url: target,
            host: "(base-url-relatif)",
            path: target,
            sourceFile: file.path,
            sourceKind: mapSourceKind(file),
            methodHint: m[1],
          });
        }
      }
    } else if (file.binaryHeader) {
      const joined = file.binaryHeader.extractedStrings.join("\n");
      for (const rule of LIBRARY_RULES) {
        if (rule.pattern.test(joined)) {
          registerLib(rule, file.path);
        }
      }
      for (const s of file.binaryHeader.extractedStrings) {
        if (/^(?:https?|wss?):\/\/[a-zA-Z0-9.-]+/i.test(s)) {
          addEndpoint(s, file);
        }
      }
    }
  }

  for (const dex of dexSummaries) {
    const classNamesText = dex.classes.map((c) => `${c.name} ${c.superClass ?? ""}`).join("\n");
    const stringsText = dex.interestingStrings.join("\n");
    const combined = `${classNamesText}\n${stringsText}\n${dex.urls.join("\n")}`;
    for (const rule of LIBRARY_RULES) {
      if (rule.pattern.test(combined)) {
        registerLib(rule, dex.fileName);
      }
    }
  }

  const libraries: NetworkLibraryMatch[] = [...libHits.values()]
    .map((h) => ({
      name: h.rule.name,
      category: h.rule.category,
      description: h.rule.description,
      evidenceCount: h.count,
      sources: [...h.sources],
    }))
    .sort((a, b) => b.evidenceCount - a.evidenceCount);

  const endpoints = [...endpointMap.values()];
  const domainMap = new Map<string, Set<string>>();
  for (const ep of endpoints) {
    const set = domainMap.get(ep.host) ?? new Set<string>();
    set.add(ep.url);
    domainMap.set(ep.host, set);
  }
  const domains: NetworkDomainStat[] = [...domainMap.entries()]
    .map(([host, urls]) => ({ host, count: urls.size, urls: [...urls].slice(0, 20) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 60);

  const callChains = inferCallChains(files, dexSummaries, manifest, endpoints, libraries);

  const providersNote =
    dexSummaries.length > 0
      ? "Provider dekompilasi eksternal (JADX, Ghidra, Hopper, IDA) tidak terpasang di container web ini. Backend menganalisis struktur bytecode DEX (kelas, metode, field, string), AndroidManifest.xml biner, dan string library native (.so) secara langsung."
      : "Analisis statis dilakukan langsung pada source code, konfigurasi, dan string biner yang diunggah di memori backend.";

  const summary =
    endpoints.length === 0 && libraries.length === 0
      ? "Belum terdeteksi library jaringan atau URL API eksplisit pada file yang diunggah."
      : `Terdeteksi ${libraries.length} library jaringan, ${endpoints.length} endpoint/URL (${domains.length} domain unik), dan ${callChains.length} alur pemanggilan menuju server.`;

  return {
    source: "deterministic",
    summary,
    libraries,
    endpoints,
    domains,
    callChains,
    providersNote,
  };
}

function inferCallChains(
  files: StoredFile[],
  dexSummaries: DexSummary[],
  manifest: ManifestSummary | null,
  endpoints: StaticEndpointItem[],
  libraries: NetworkLibraryMatch[],
): CallChainFlow[] {
  const chains: CallChainFlow[] = [];

  if (dexSummaries.length > 0) {
    const uiClasses: string[] = [];
    const dataClasses: string[] = [];
    const netClasses: string[] = [];
    const relatedFiles = new Set<string>();

    if (manifest) {
      for (const act of manifest.launcherActivities) uiClasses.push(act);
      for (const act of manifest.activities.slice(0, 6)) {
        if (!uiClasses.includes(act.name)) uiClasses.push(act.name);
      }
      const mf = files.find((f) => f.category === "manifest");
      if (mf) relatedFiles.add(mf.path);
    }

    for (const dex of dexSummaries) {
      let usedDex = false;
      for (const cls of dex.classes) {
        const lower = cls.name.toLowerCase();
        if (/(?:activity|fragment|screen|dialog|compose|adapter)$/.test(lower) && uiClasses.length < 10) {
          if (!uiClasses.includes(cls.name)) uiClasses.push(cls.name);
          usedDex = true;
        }
        if (
          /(?:repository|repo|viewmodel|presenter|usecase|interactor|manager|datasource|service)$/.test(lower) &&
          dataClasses.length < 10
        ) {
          if (!dataClasses.includes(cls.name)) dataClasses.push(cls.name);
          usedDex = true;
        }
        if (
          /(?:api|apiservice|http|client|retrofit|okhttp|network|socket|graphql|endpoint|remote)$/.test(lower) &&
          netClasses.length < 10
        ) {
          if (!netClasses.includes(cls.name)) netClasses.push(cls.name);
          usedDex = true;
        }
      }
      if (usedDex) relatedFiles.add(dex.fileName);
    }

    if (uiClasses.length > 0 || dataClasses.length > 0 || netClasses.length > 0) {
      chains.push({
        id: "dex-main-chain",
        title: "Alur UI Android → Layer Data → Klien Jaringan",
        uiLayer: uiClasses.slice(0, 6).map((s) => s.split(".").pop() ?? s),
        dataLayer: dataClasses.slice(0, 6).map((s) => s.split(".").pop() ?? s),
        networkLayer:
          netClasses.length > 0
            ? netClasses.slice(0, 6).map((s) => s.split(".").pop() ?? s)
            : libraries.slice(0, 4).map((l) => l.name),
        endpoints: endpoints.slice(0, 6).map((e) => e.url),
        basis: netClasses.length > 0 && dataClasses.length > 0 ? "derivation" : "inference",
        explanation:
          "Dipetakan dari nama kelas Activity/Fragment, pola kelas Repository/ViewModel/Service, serta kelas klien HTTP/API di dalam bytecode DEX.",
        files: [...relatedFiles].slice(0, 6),
      });
    }
  } else {
    const uiFiles = files.filter(
      (f) => f.category === "code" && /(?:component|page|screen|view|ui|app\.|index\.|\.tsx$|\.jsx$|\.vue$|\.html$)/i.test(f.path),
    );
    const dataFiles = files.filter(
      (f) => f.category === "code" && /(?:repo|service|store|hook|context|controller|handler|usecase|manager)/i.test(f.path),
    );
    const netFiles = files.filter(
      (f) =>
        f.category === "code" &&
        (/(?:api|client|http|fetch|axios|socket|graphql|network|request)/i.test(f.path) || f.urls.length > 0),
    );

    if (uiFiles.length > 0 || netFiles.length > 0) {
      chains.push({
        id: "code-main-chain",
        title: "Alur Antarmuka → Layanan Data → Request Server",
        uiLayer: uiFiles.slice(0, 6).map((f) => f.path),
        dataLayer: dataFiles.slice(0, 6).map((f) => f.path),
        networkLayer:
          netFiles.length > 0
            ? netFiles.slice(0, 6).map((f) => f.path)
            : libraries.slice(0, 4).map((l) => l.name),
        endpoints: endpoints.slice(0, 6).map((e) => e.url),
        basis: netFiles.length > 0 ? "derivation" : "inference",
        explanation:
          "Disusun dari struktur direktori UI/komponen, layer layanan/repository, dan file yang memuat URL atau panggilan klien HTTP.",
        files: [...new Set([...uiFiles, ...dataFiles, ...netFiles].map((f) => f.path))].slice(0, 8),
      });
    }
  }

  return chains;
}

function sanitizeHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, 40)) {
      if (!item || typeof item !== "object") continue;
      const name = String((item as { name?: unknown }).name ?? "").trim();
      const value = String((item as { value?: unknown }).value ?? "");
      if (!name) continue;
      out[name] = SENSITIVE_HEADER_NAMES.has(name.toLowerCase()) ? "[disamarkan]" : value.slice(0, 300);
    }
  } else if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 40)) {
      out[k] = SENSITIVE_HEADER_NAMES.has(k.toLowerCase()) ? "[disamarkan]" : String(v ?? "").slice(0, 300);
    }
  }
  return out;
}

export function buildReconciliation(
  staticProfile: StaticNetworkProfile,
  requests: DynamicRequestEntry[],
): NetworkReconciliationItem[] {
  const map = new Map<string, NetworkReconciliationItem>();

  for (const ep of staticProfile.endpoints) {
    if (ep.host === "(base-url-relatif)") continue;
    const normPath = normalizePathTemplate(ep.path);
    const key = `${ep.host} ${normPath}`;
    const existing = map.get(key) ?? {
      key,
      host: ep.host,
      path: normPath,
      staticMatched: true,
      dynamicCount: 0,
      methods: [],
      statuses: [],
      staticSources: [],
      exampleUrl: ep.url,
    };
    existing.staticMatched = true;
    if (ep.methodHint && !existing.methods.includes(ep.methodHint)) {
      existing.methods.push(ep.methodHint);
    }
    if (!existing.staticSources.includes(ep.sourceFile) && existing.staticSources.length < 5) {
      existing.staticSources.push(ep.sourceFile);
    }
    map.set(key, existing);
  }

  for (const req of requests) {
    const normPath = normalizePathTemplate(req.path);
    const key = `${req.host} ${normPath}`;
    const existing = map.get(key) ?? {
      key,
      host: req.host,
      path: normPath,
      staticMatched: false,
      dynamicCount: 0,
      methods: [],
      statuses: [],
      staticSources: [],
      exampleUrl: req.url,
    };
    existing.dynamicCount += 1;
    if (req.method && !existing.methods.includes(req.method)) existing.methods.push(req.method);
    if (req.status > 0 && !existing.statuses.includes(req.status)) existing.statuses.push(req.status);
    map.set(key, existing);
  }

  return [...map.values()].sort((a, b) => {
    const scoreA = (a.staticMatched && a.dynamicCount > 0 ? 4 : a.dynamicCount > 0 ? 2 : 1);
    const scoreB = (b.staticMatched && b.dynamicCount > 0 ? 4 : b.dynamicCount > 0 ? 2 : 1);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return b.dynamicCount - a.dynamicCount;
  });
}

export function parseDynamicCapture(
  fileName: string,
  bytes: Uint8Array,
  staticProfile: StaticNetworkProfile,
): DynamicCaptureReport {
  const warnings: string[] = [];
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const requests: DynamicRequestEntry[] = [];
  let format: DynamicCaptureReport["format"] = "log";
  const MAX_REQUESTS = 500;

  let parsedJson: unknown = null;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    parsedJson = null;
  }

  if (parsedJson && typeof parsedJson === "object") {
    const harEntries = (parsedJson as { log?: { entries?: unknown[] } }).log?.entries;
    if (Array.isArray(harEntries)) {
      format = "har";
      for (const rawEntry of harEntries.slice(0, MAX_REQUESTS)) {
        if (!rawEntry || typeof rawEntry !== "object") continue;
        const entry = rawEntry as {
          startedDateTime?: string;
          time?: number;
          request?: {
            method?: string;
            url?: string;
            bodySize?: number;
            headers?: unknown;
            postData?: { text?: string };
          };
          response?: {
            status?: number;
            bodySize?: number;
            headers?: unknown;
            content?: { mimeType?: string; size?: number; text?: string };
          };
        };
        const url = String(entry.request?.url ?? "");
        const parsed = safeParseUrl(url);
        if (!parsed) continue;
        requests.push({
          id: randomUUID(),
          timestamp: String(entry.startedDateTime ?? ""),
          method: String(entry.request?.method ?? "GET").toUpperCase(),
          url,
          host: parsed.host,
          path: parsed.path,
          status: Number(entry.response?.status ?? 0),
          mimeType: String(entry.response?.content?.mimeType ?? ""),
          durationMs: Math.round(Number(entry.time ?? 0)),
          requestSize: Math.max(0, Number(entry.request?.bodySize ?? 0)),
          responseSize: Math.max(0, Number(entry.response?.content?.size ?? entry.response?.bodySize ?? 0)),
          requestHeaders: sanitizeHeaders(entry.request?.headers),
          responseHeaders: sanitizeHeaders(entry.response?.headers),
          requestPreview: String(entry.request?.postData?.text ?? "").slice(0, 1200),
          responsePreview: String(entry.response?.content?.text ?? "").slice(0, 1200),
        });
      }
      if (harEntries.length > MAX_REQUESTS) {
        warnings.push(`File HAR memiliki ${harEntries.length} request; ${MAX_REQUESTS} request pertama ditampilkan.`);
      }
    } else {
      const list = Array.isArray(parsedJson)
        ? parsedJson
        : Array.isArray((parsedJson as { requests?: unknown[] }).requests)
          ? (parsedJson as { requests: unknown[] }).requests
          : [];
      if (list.length > 0) {
        format = "json";
        for (const item of list.slice(0, MAX_REQUESTS)) {
          if (!item || typeof item !== "object") continue;
          const rec = item as Record<string, unknown>;
          const url = String(rec.url ?? "");
          const parsed = safeParseUrl(url);
          if (!parsed) continue;
          requests.push({
            id: randomUUID(),
            timestamp: String(rec.timestamp ?? rec.time ?? ""),
            method: String(rec.method ?? "GET").toUpperCase(),
            url,
            host: parsed.host,
            path: parsed.path,
            status: Number(rec.status ?? rec.statusCode ?? 0),
            mimeType: String(rec.mimeType ?? rec.contentType ?? ""),
            durationMs: Math.round(Number(rec.durationMs ?? rec.duration ?? 0)),
            requestSize: Number(rec.requestSize ?? 0),
            responseSize: Number(rec.responseSize ?? 0),
            requestHeaders: sanitizeHeaders(rec.requestHeaders ?? rec.headers),
            responseHeaders: sanitizeHeaders(rec.responseHeaders),
            requestPreview: String(rec.requestBody ?? rec.body ?? "").slice(0, 1200),
            responsePreview: String(rec.responseBody ?? rec.response ?? "").slice(0, 1200),
          });
        }
      }
    }
  }

  if (requests.length === 0) {
    format = "log";
    const lines = text.split("\n");
    for (const line of lines) {
      if (requests.length >= MAX_REQUESTS) break;
      const m = line.match(/\b(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+(https?:\/\/[^\s"'<>]+)/i);
      if (!m) continue;
      const url = m[2].replace(/[),.;]+$/, "");
      const parsed = safeParseUrl(url);
      if (!parsed) continue;
      const statusMatch = line.match(/\b([1-5]\d{2})\b/);
      requests.push({
        id: randomUUID(),
        timestamp: "",
        method: m[1].toUpperCase(),
        url,
        host: parsed.host,
        path: parsed.path,
        status: statusMatch ? Number(statusMatch[1]) : 0,
        mimeType: "",
        durationMs: 0,
        requestSize: 0,
        responseSize: 0,
        requestHeaders: {},
        responseHeaders: {},
        requestPreview: "",
        responsePreview: line.trim().slice(0, 300),
      });
    }
  }

  if (requests.length === 0) {
    warnings.push(
      "Tidak ditemukan entri request HTTP/HTTPS yang valid. Gunakan ekspor .har (HTTP Archive), JSON daftar request, atau log teks berisi pola 'METHOD https://...'.",
    );
  }

  const uniqueDomains = [...new Set(requests.map((r) => r.host))].sort();
  const reconciliation = buildReconciliation(staticProfile, requests);

  return {
    fileName,
    format,
    totalRequests: requests.length,
    uniqueDomains,
    requests,
    reconciliation,
    warnings,
    uploadedAt: new Date().toISOString(),
  };
}
