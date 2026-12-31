import { configure, Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import type {
  CloneGeneratedFile,
  CloneProjectOptions,
  CloneProjectPreview,
  SimulatorScreen,
  SimulatorWidget,
  StaticEndpointItem,
} from "../shared/types.js";
import type { StoredSession } from "./analyzer.js";

configure({ useWebWorkers: false });

const MAX_SCREENS = 12;
const MAX_STRINGS = 160;
const MAX_ENDPOINTS = 40;
const MAX_PERMISSIONS = 40;
const MAX_GENERATED_FILES = 60;
const PACKAGE_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const VERSION_NAME_PATTERN = /^[A-Za-z0-9._+-]{1,32}$/;
const ANDROID_PERMISSION_PATTERN = /^[A-Za-z0-9._]{3,120}$/;
const RESOURCE_KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const RESERVED_SEGMENTS = new Set([
  "abstract",
  "assert",
  "boolean",
  "break",
  "byte",
  "case",
  "catch",
  "char",
  "class",
  "const",
  "continue",
  "default",
  "do",
  "double",
  "else",
  "enum",
  "extends",
  "final",
  "finally",
  "float",
  "for",
  "goto",
  "if",
  "implements",
  "import",
  "instanceof",
  "int",
  "interface",
  "long",
  "native",
  "new",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "short",
  "static",
  "strictfp",
  "super",
  "switch",
  "synchronized",
  "this",
  "throw",
  "throws",
  "transient",
  "try",
  "void",
  "volatile",
  "while",
  "true",
  "false",
  "null",
  "object",
  "fun",
  "val",
  "var",
  "when",
]);

export class CloneBuilderError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function byteLength(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function escapeXmlStringResource(value: string): string {
  return escapeXml(
    value
      .replaceAll("\\", "\\\\")
      .replaceAll("\r", " ")
      .replaceAll("\n", "\\n")
      .replaceAll('"', '\\"')
      .replaceAll("'", "\\'"),
  );
}

function escapeKotlinString(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("$", "\\$")
    .replaceAll("\r", " ")
    .replaceAll("\n", "\\n");
}

function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

function toSnakeCase(value: string, fallback: string): string {
  const cleaned = value
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `item_${cleaned}` : cleaned.slice(0, 48);
}

function toPascalCase(value: string, fallback: string): string {
  const words = value
    .replace(/\.[^.]+$/, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  const joined = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("")
    .replace(/[^A-Za-z0-9]/g, "");
  if (!joined) return fallback;
  return /^[0-9]/.test(joined) ? `${fallback}${joined}` : joined.slice(0, 48);
}

function toCamelCase(value: string, fallback: string): string {
  const pascal = toPascalCase(value, fallback);
  const candidate = pascal.charAt(0).toLowerCase() + pascal.slice(1);
  if (!candidate || RESERVED_SEGMENTS.has(candidate)) {
    return `${fallback}Action`;
  }
  return candidate;
}

function sanitizeZipPath(rawPath: string): string {
  const normalized = rawPath.replaceAll("\\", "/").replace(/^\/+/, "");
  const segments = normalized
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..");
  if (segments.length === 0) {
    throw new CloneBuilderError("Jalur file proyek tidak valid.", 400);
  }
  return segments.join("/");
}

function sanitizeSlug(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "rea-clone-app";
}

function deriveDefaultPackageName(session: StoredSession): string {
  const original = (session.manifest?.packageName ?? "").trim().toLowerCase();
  if (original && PACKAGE_PATTERN.test(original)) {
    const candidate = `${original}.clone`;
    const segments = candidate.split(".");
    if (candidate.length <= 110 && segments.every((s) => !RESERVED_SEGMENTS.has(s))) {
      return candidate;
    }
  }
  const baseSlug = sanitizeSlug(session.simulator?.appName || session.name).replaceAll("-", "_");
  const safeSeg = /^[a-z]/.test(baseSlug) ? baseSlug : `app_${baseSlug}`;
  const trimmedSeg = safeSeg.replace(/[^a-z0-9_]/g, "").slice(0, 28) || "aplikasi";
  const finalSeg = RESERVED_SEGMENTS.has(trimmedSeg) ? `${trimmedSeg}_app` : trimmedSeg;
  return `com.reastudio.${finalSeg}.clone`;
}

function parseBoundedSdk(raw: string | null | undefined, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function defaultCloneOptions(session: StoredSession): CloneProjectOptions {
  const rawName = stripControlChars(session.simulator?.appName || session.name.replace(/\.[^.]+$/, ""));
  const appName = (rawName ? `${rawName} Clone` : "Aplikasi Clone").slice(0, 60);
  const rawVersion = (session.manifest?.versionName ?? "1.0.0").trim();
  const versionName = VERSION_NAME_PATTERN.test(rawVersion) ? rawVersion : "1.0.0";
  const rawCode = Number.parseInt(String(session.manifest?.versionCode ?? "1"), 10);
  const versionCode = Number.isInteger(rawCode) && rawCode >= 1 && rawCode <= 2_147_483_646 ? rawCode + 1 : 1;
  const minSdk = parseBoundedSdk(session.manifest?.minSdkVersion, 24, 21, 35);
  const targetSdk = Math.max(minSdk, parseBoundedSdk(session.manifest?.targetSdkVersion, 34, 21, 36));

  return {
    appName,
    packageName: deriveDefaultPackageName(session),
    versionName,
    versionCode,
    minSdk,
    targetSdk,
    includeLayouts: true,
    includeStrings: true,
    includeApiStubs: true,
    includePermissions: true,
  };
}

export function validateCloneOptions(raw: unknown, session: StoredSession): CloneProjectOptions {
  const defaults = defaultCloneOptions(session);
  if (!raw || typeof raw !== "object") {
    return defaults;
  }
  const input = raw as Record<string, unknown>;

  const appName = stripControlChars(
    typeof input.appName === "string" ? input.appName : defaults.appName,
  );
  if (appName.length < 1 || appName.length > 60) {
    throw new CloneBuilderError("Nama aplikasi baru harus antara 1 hingga 60 karakter.");
  }

  const packageName = (
    typeof input.packageName === "string" ? input.packageName : defaults.packageName
  )
    .trim()
    .toLowerCase();
  if (packageName.length > 120 || !PACKAGE_PATTERN.test(packageName)) {
    throw new CloneBuilderError(
      "Package name tidak valid. Gunakan huruf kecil dan minimal dua segmen dipisah titik, misalnya com.contoh.appclone.",
    );
  }
  const pkgSegments = packageName.split(".");
  if (pkgSegments.some((seg) => RESERVED_SEGMENTS.has(seg))) {
    throw new CloneBuilderError(
      "Package name mengandung kata kunci terlarang Java/Kotlin (seperti class, default, new, package).",
    );
  }

  const versionName = (
    typeof input.versionName === "string" ? input.versionName : defaults.versionName
  ).trim();
  if (!VERSION_NAME_PATTERN.test(versionName)) {
    throw new CloneBuilderError(
      "Version name hanya boleh berisi huruf, angka, titik, garis bawah, minus, atau plus (maks. 32 karakter).",
    );
  }

  const versionCode = Number(input.versionCode ?? defaults.versionCode);
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2_147_483_647) {
    throw new CloneBuilderError("Version code harus berupa bilangan bulat positif.");
  }

  const minSdk = Number(input.minSdk ?? defaults.minSdk);
  const targetSdk = Number(input.targetSdk ?? defaults.targetSdk);
  if (!Number.isInteger(minSdk) || minSdk < 21 || minSdk > 35) {
    throw new CloneBuilderError("Min SDK harus berada di antara 21 dan 35.");
  }
  if (!Number.isInteger(targetSdk) || targetSdk < minSdk || targetSdk > 36) {
    throw new CloneBuilderError("Target SDK harus lebih besar atau sama dengan Min SDK (maks. 36).");
  }

  return {
    appName,
    packageName,
    versionName,
    versionCode,
    minSdk,
    targetSdk,
    includeLayouts: input.includeLayouts !== false,
    includeStrings: input.includeStrings !== false,
    includeApiStubs: input.includeApiStubs !== false,
    includePermissions: input.includePermissions !== false,
  };
}

function collectStringResources(session: StoredSession, appName: string): Map<string, string> {
  const map = new Map<string, string>();
  map.set("app_name", appName);

  for (const file of session.files) {
    if (!file.hasTextContent || !file.content) continue;
    const lower = file.path.toLowerCase();
    if (!lower.endsWith("strings.xml") && !lower.includes("res/values")) continue;
    for (const m of file.content.matchAll(
      /<string\b[^>]*name\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/string>/gi,
    )) {
      if (map.size >= MAX_STRINGS) break;
      const rawKey = m[1].trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_");
      if (rawKey === "app_name" || !RESOURCE_KEY_PATTERN.test(rawKey) || map.has(rawKey)) {
        continue;
      }
      const val = stripControlChars(m[2].replace(/<[^>]+>/g, ""));
      if (val && !val.startsWith("@0x")) {
        map.set(rawKey, val.slice(0, 120));
      }
    }
  }
  return map;
}

function uniqueClassName(raw: string, fallback: string, used: Set<string>): string {
  const base = toPascalCase(raw, fallback);
  const withSuffix = base.endsWith("Activity") ? base : `${base}Activity`;
  let name = withSuffix;
  let counter = 2;
  while (used.has(name)) {
    name = `${withSuffix.replace(/Activity$/, "")}${counter}Activity`;
    counter += 1;
  }
  used.add(name);
  return name;
}

function uniqueLayoutName(raw: string, fallback: string, used: Set<string>): string {
  const base = toSnakeCase(raw.replace(/\.xml$/i, ""), fallback);
  const withPrefix = base.startsWith("activity_") ? base : `activity_${base}`;
  let name = withPrefix.slice(0, 48);
  let counter = 2;
  while (used.has(name)) {
    name = `${withPrefix.slice(0, 42)}_${counter}`;
    counter += 1;
  }
  used.add(name);
  return name;
}

function uniqueWidgetId(widget: SimulatorWidget, idx: number, used: Set<string>): string {
  const raw = widget.androidId || widget.label || `${widget.widgetType}_${idx + 1}`;
  let id = toSnakeCase(raw, `widget_${idx + 1}`).slice(0, 40);
  if (used.has(id)) {
    id = `${id}_${idx + 1}`;
  }
  used.add(id);
  return id;
}

interface ScreenPlan {
  screen: SimulatorScreen | null;
  className: string;
  layoutName: string;
  isLauncher: boolean;
  exported: boolean;
  title: string;
  widgets: Array<{
    widget: SimulatorWidget;
    viewId: string;
  }>;
}

function buildScreenPlans(session: StoredSession): ScreenPlan[] {
  const screens = (session.simulator?.screens ?? []).slice(0, MAX_SCREENS);
  const usedClasses = new Set<string>();
  const usedLayouts = new Set<string>();

  if (screens.length === 0) {
    return [
      {
        screen: null,
        className: "MainActivity",
        layoutName: "activity_main",
        isLauncher: true,
        exported: true,
        title: session.simulator?.appName || session.name,
        widgets: [],
      },
    ];
  }

  const ordered = [...screens].sort(
    (a, b) => Number(Boolean(b.isLauncher)) - Number(Boolean(a.isLauncher)),
  );

  return ordered.map((screen, index) => {
    const shortName = screen.activityName.split(".").pop()?.split("/").pop() ?? screen.title;
    const className = uniqueClassName(
      index === 0 && !/activity$/i.test(shortName) ? "MainActivity" : shortName,
      `Screen${index + 1}`,
      usedClasses,
    );
    const layoutBase = screen.layoutFile
      ? screen.layoutFile.split("/").pop() ?? shortName
      : className.replace(/Activity$/, "");
    const layoutName = uniqueLayoutName(layoutBase, `activity_screen_${index + 1}`, usedLayouts);
    const usedIds = new Set<string>();
    const widgets = screen.widgets.slice(0, 14).map((widget, wIdx) => ({
      widget,
      viewId: uniqueWidgetId(widget, wIdx, usedIds),
    }));
    return {
      screen,
      className,
      layoutName,
      isLauncher: index === 0,
      exported: index === 0 || Boolean(screen.exported),
      title: stripControlChars(screen.title) || className,
      widgets,
    };
  });
}

function renderLayoutXml(plan: ScreenPlan, options: CloneProjectOptions): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<ScrollView xmlns:android="http://schemas.android.com/apk/res/android"',
    '    android:layout_width="match_parent"',
    '    android:layout_height="match_parent"',
    '    android:fillViewport="true"',
    '    android:background="#F8FAFC">',
    "",
    '    <LinearLayout',
    '        android:layout_width="match_parent"',
    '        android:layout_height="wrap_content"',
    '        android:orientation="vertical"',
    '        android:padding="20dp">',
    "",
    '        <TextView',
    '            android:id="@+id/tvScreenTitle"',
    '            android:layout_width="match_parent"',
    '            android:layout_height="wrap_content"',
    `            android:text="${escapeXml(plan.isLauncher ? options.appName : plan.title)}"`,
    '            android:textColor="#0F172A"',
    '            android:textSize="22sp"',
    '            android:textStyle="bold"',
    '            android:layout_marginBottom="6dp" />',
    "",
    '        <TextView',
    '            android:id="@+id/tvScreenSubtitle"',
    '            android:layout_width="match_parent"',
    '            android:layout_height="wrap_content"',
    `            android:text="${escapeXml(plan.screen?.subtitle ?? "Kerangka layar hasil rekonstruksi REA Studio")}"`,
    '            android:textColor="#475569"',
    '            android:textSize="13sp"',
    '            android:layout_marginBottom="20dp" />',
  ];

  if (plan.widgets.length === 0) {
    lines.push(
      "",
      '        <Button',
      '            android:id="@+id/btnPrimaryAction"',
      '            android:layout_width="match_parent"',
      '            android:layout_height="wrap_content"',
      '            android:text="Mulai Aplikasi"',
      '            android:layout_marginTop="8dp" />',
    );
  } else {
    for (const { widget, viewId } of plan.widgets) {
      const label = escapeXml(stripControlChars(widget.label) || widget.widgetType);
      const hint = escapeXml(stripControlChars(widget.hint || widget.label) || "Masukkan teks");
      lines.push("");
      if (widget.widgetType === "button" || widget.widgetType === "nav") {
        lines.push(
          "        <Button",
          `            android:id="@+id/${viewId}"`,
          '            android:layout_width="match_parent"',
          '            android:layout_height="wrap_content"',
          `            android:text="${label}"`,
          '            android:layout_marginBottom="10dp" />',
        );
      } else if (widget.widgetType === "input") {
        lines.push(
          "        <EditText",
          `            android:id="@+id/${viewId}"`,
          '            android:layout_width="match_parent"',
          '            android:layout_height="wrap_content"',
          `            android:hint="${hint}"`,
          '            android:inputType="text"',
          '            android:minHeight="48dp"',
          '            android:layout_marginBottom="10dp" />',
        );
      } else if (widget.widgetType === "switch") {
        lines.push(
          "        <CheckBox",
          `            android:id="@+id/${viewId}"`,
          '            android:layout_width="match_parent"',
          '            android:layout_height="wrap_content"',
          `            android:text="${label}"`,
          '            android:minHeight="48dp"',
          '            android:layout_marginBottom="8dp" />',
        );
      } else if (widget.widgetType === "list") {
        lines.push(
          "        <TextView",
          `            android:id="@+id/${viewId}"`,
          '            android:layout_width="match_parent"',
          '            android:layout_height="wrap_content"',
          `            android:text="${label} (ganti dengan RecyclerView sesuai kebutuhan)"`,
          '            android:background="#FFFFFF"',
          '            android:padding="14dp"',
          '            android:textColor="#334155"',
          '            android:layout_marginBottom="10dp" />',
        );
      } else if (widget.widgetType === "image") {
        lines.push(
          "        <ImageView",
          `            android:id="@+id/${viewId}"`,
          '            android:layout_width="match_parent"',
          '            android:layout_height="120dp"',
          `            android:contentDescription="${label}"`,
          '            android:background="#E2E8F0"',
          '            android:layout_marginBottom="10dp" />',
        );
      } else {
        lines.push(
          "        <TextView",
          `            android:id="@+id/${viewId}"`,
          '            android:layout_width="match_parent"',
          '            android:layout_height="wrap_content"',
          `            android:text="${label}"`,
          '            android:textColor="#1E293B"',
          '            android:textSize="15sp"',
          '            android:layout_marginBottom="8dp" />',
        );
      }
    }
  }

  lines.push("", "    </LinearLayout>", "</ScrollView>", "");
  return lines.join("\n");
}

function renderActivityKotlin(
  plan: ScreenPlan,
  options: CloneProjectOptions,
  screenIdToClass: Map<string, string>,
): string {
  const hasBindings = options.includeLayouts;
  const navImports = new Set<string>();
  const listenerLines: string[] = [];

  if (hasBindings) {
    for (const { widget, viewId } of plan.widgets) {
      if (widget.widgetType !== "button" && widget.widgetType !== "nav") continue;
      const targetClass = widget.targetScreenId ? screenIdToClass.get(widget.targetScreenId) : undefined;
      if (targetClass && targetClass !== plan.className) {
        navImports.add("import android.content.Intent");
        listenerLines.push(
          `        findViewById<Button>(R.id.${viewId})?.setOnClickListener {`,
          `            startActivity(Intent(this, ${targetClass}::class.java))`,
          "        }",
        );
      } else {
        listenerLines.push(
          `        findViewById<Button>(R.id.${viewId})?.setOnClickListener {`,
          `            showFeedback("${escapeKotlinString(widget.label)}")`,
          "        }",
        );
      }
    }

    if (plan.widgets.length === 0) {
      listenerLines.push(
        "        findViewById<Button>(R.id.btnPrimaryAction)?.setOnClickListener {",
        `            showFeedback("${escapeKotlinString(plan.title)}")`,
        "        }",
      );
    }
  }

  const methodStubs: string[] = [];
  const usedMethodNames = new Set<string>(["onCreate", "showFeedback"]);
  for (const sig of (plan.screen?.lifecycleMethods ?? []).slice(0, 6)) {
    const rawMethod = sig.split(".").pop()?.replace(/\(.*$/, "").trim() ?? "";
    if (!rawMethod || ["onCreate", "onResume", "onPause", "onDestroy", "onStart", "onStop", "<init>", "<clinit>"].includes(rawMethod)) {
      continue;
    }
    const fnName = toCamelCase(rawMethod, "handleStep");
    if (usedMethodNames.has(fnName)) continue;
    usedMethodNames.add(fnName);
    methodStubs.push(
      `    fun ${fnName}() {`,
      `        showFeedback("${escapeKotlinString(rawMethod)}")`,
      "    }",
      "",
    );
  }

  const imports = [
    "import android.os.Bundle",
    "import android.widget.Button",
    "import android.widget.Toast",
    "import androidx.appcompat.app.AppCompatActivity",
    ...navImports,
  ].sort();

  const lines: string[] = [
    `package ${options.packageName}`,
    "",
    ...imports,
    "",
    `class ${plan.className} : AppCompatActivity() {`,
    "    override fun onCreate(savedInstanceState: Bundle?) {",
    "        super.onCreate(savedInstanceState)",
  ];

  if (hasBindings) {
    lines.push(`        setContentView(R.layout.${plan.layoutName})`);
  }

  if (listenerLines.length > 0) {
    lines.push("", ...listenerLines);
  }

  lines.push(
    "    }",
    "",
    ...methodStubs,
    "    private fun showFeedback(actionName: String) {",
    '        Toast.makeText(this, "Aksi kerangka: $actionName", Toast.LENGTH_SHORT).show()',
    "    }",
    "}",
    "",
  );

  return lines.join("\n");
}

function collectEndpoints(session: StoredSession): Array<{
  method: string;
  baseUrl: string;
  path: string;
  fnName: string;
  originalUrl: string;
}> {
  const rawEndpoints: StaticEndpointItem[] = (session.network?.endpoints ?? []).slice(0, MAX_ENDPOINTS);
  const seen = new Set<string>();
  const usedFns = new Set<string>();
  const results: Array<{
    method: string;
    baseUrl: string;
    path: string;
    fnName: string;
    originalUrl: string;
  }> = [];

  for (const ep of rawEndpoints) {
    let parsed: URL;
    try {
      parsed = new URL(ep.url);
    } catch {
      continue;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
    const method = /^(GET|POST|PUT|PATCH|DELETE|HEAD)$/i.test(ep.methodHint ?? "")
      ? String(ep.methodHint).toUpperCase()
      : "GET";
    const cleanPath = (parsed.pathname || "/").replace(/^\/+/, "");
    const key = `${method} ${parsed.origin}/${cleanPath}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const pathToken = cleanPath.split("/").filter(Boolean).slice(-2).join("_") || "root";
    let fnName = toCamelCase(`${method.toLowerCase()}_${pathToken}`, "requestEndpoint");
    let suffix = 2;
    while (usedFns.has(fnName)) {
      fnName = `${toCamelCase(`${method.toLowerCase()}_${pathToken}`, "requestEndpoint")}${suffix}`;
      suffix += 1;
    }
    usedFns.add(fnName);

    results.push({
      method,
      baseUrl: `${parsed.origin}/`,
      path: cleanPath,
      fnName,
      originalUrl: ep.url,
    });
  }

  return results;
}

function renderApiServiceKotlin(
  options: CloneProjectOptions,
  endpoints: ReturnType<typeof collectEndpoints>,
): string {
  const httpMethods = [...new Set(endpoints.map((e) => e.method))].sort();
  const lines: string[] = [
    `package ${options.packageName}.network`,
    "",
    "import okhttp3.ResponseBody",
    "import retrofit2.Response",
    ...httpMethods.map((m) => `import retrofit2.http.${m}`),
    "",
    "interface ApiService {",
  ];

  for (const ep of endpoints) {
    const safePath = escapeKotlinString(ep.path);
    lines.push(
      `    @${ep.method}("${safePath}")`,
      `    suspend fun ${ep.fnName}(): Response<ResponseBody>`,
      "",
    );
  }

  lines.push("}", "");
  return lines.join("\n");
}

function renderApiClientKotlin(options: CloneProjectOptions, primaryBaseUrl: string): string {
  return [
    `package ${options.packageName}.network`,
    "",
    "import okhttp3.OkHttpClient",
    "import retrofit2.Retrofit",
    "import retrofit2.converter.gson.GsonConverterFactory",
    "import java.util.concurrent.TimeUnit",
    "",
    "object ApiClient {",
    `    const val BASE_URL = "${escapeKotlinString(primaryBaseUrl)}"`,
    "",
    "    private val okHttpClient: OkHttpClient by lazy {",
    "        OkHttpClient.Builder()",
    "            .connectTimeout(20, TimeUnit.SECONDS)",
    "            .readTimeout(20, TimeUnit.SECONDS)",
    "            .build()",
    "    }",
    "",
    "    val service: ApiService by lazy {",
    "        Retrofit.Builder()",
    "            .baseUrl(BASE_URL)",
    "            .client(okHttpClient)",
    "            .addConverterFactory(GsonConverterFactory.create())",
    "            .build()",
    "            .create(ApiService::class.java)",
    "    }",
    "}",
    "",
  ].join("\n");
}

function renderManifestXml(
  options: CloneProjectOptions,
  plans: ScreenPlan[],
  permissions: string[],
): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
    "",
  ];

  for (const perm of permissions) {
    lines.push(`    <uses-permission android:name="${escapeXml(perm)}" />`);
  }
  if (permissions.length > 0) lines.push("");

  lines.push(
    "    <application",
    '        android:allowBackup="false"',
    '        android:label="@string/app_name"',
    '        android:supportsRtl="true"',
    '        android:theme="@style/Theme.CloneApp">',
    "",
  );

  for (const plan of plans) {
    if (plan.isLauncher) {
      lines.push(
        "        <activity",
        `            android:name=".${plan.className}"`,
        '            android:exported="true">',
        "            <intent-filter>",
        '                <action android:name="android.intent.action.MAIN" />',
        '                <category android:name="android.intent.category.LAUNCHER" />',
        "            </intent-filter>",
        "        </activity>",
        "",
      );
    } else {
      lines.push(
        "        <activity",
        `            android:name=".${plan.className}"`,
        `            android:exported="${plan.exported ? "true" : "false"}" />`,
      );
    }
  }

  lines.push("    </application>", "</manifest>", "");
  return lines.join("\n");
}

function renderStringsXml(strings: Map<string, string>): string {
  const lines: string[] = ['<?xml version="1.0" encoding="utf-8"?>', "<resources>"];
  for (const [key, val] of strings) {
    lines.push(`    <string name="${escapeXml(key)}">${escapeXmlStringResource(val)}</string>`);
  }
  lines.push("</resources>", "");
  return lines.join("\n");
}

function renderThemesXml(): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    "<resources>",
    '    <style name="Theme.CloneApp" parent="Theme.MaterialComponents.DayNight.NoActionBar">',
    '        <item name="colorPrimary">#1D4ED8</item>',
    '        <item name="colorPrimaryVariant">#1E40AF</item>',
    '        <item name="colorOnPrimary">#FFFFFF</item>',
    '        <item name="android:statusBarColor">#1E3A8A</item>',
    "    </style>",
    "</resources>",
    "",
  ].join("\n");
}

function renderAppGradleKts(options: CloneProjectOptions, includeRetrofit: boolean): string {
  const extraDeps = includeRetrofit
    ? [
        '    implementation("com.squareup.retrofit2:retrofit:2.11.0")',
        '    implementation("com.squareup.retrofit2:converter-gson:2.11.0")',
        '    implementation("com.squareup.okhttp3:okhttp:4.12.0")',
      ]
    : [];

  return [
    "plugins {",
    '    id("com.android.application")',
    '    id("org.jetbrains.kotlin.android")',
    "}",
    "",
    "android {",
    `    namespace = "${escapeKotlinString(options.packageName)}"`,
    `    compileSdk = ${Math.max(34, options.targetSdk)}`,
    "",
    "    defaultConfig {",
    `        applicationId = "${escapeKotlinString(options.packageName)}"`,
    `        minSdk = ${options.minSdk}`,
    `        targetSdk = ${options.targetSdk}`,
    `        versionCode = ${options.versionCode}`,
    `        versionName = "${escapeKotlinString(options.versionName)}"`,
    "    }",
    "",
    "    buildFeatures {",
    "        viewBinding = true",
    "    }",
    "",
    "    compileOptions {",
    "        sourceCompatibility = JavaVersion.VERSION_17",
    "        targetCompatibility = JavaVersion.VERSION_17",
    "    }",
    "",
    "    kotlinOptions {",
    '        jvmTarget = "17"',
    "    }",
    "}",
    "",
    "dependencies {",
    '    implementation("androidx.core:core-ktx:1.13.1")',
    '    implementation("androidx.appcompat:appcompat:1.7.0")',
    '    implementation("com.google.android.material:material:1.12.0")',
    '    implementation("androidx.activity:activity-ktx:1.9.3")',
    ...extraDeps,
    "}",
    "",
  ].join("\n");
}

function renderRootGradleKts(): string {
  return [
    "plugins {",
    '    id("com.android.application") version "8.5.2" apply false',
    '    id("org.jetbrains.kotlin.android") version "1.9.24" apply false',
    "}",
    "",
  ].join("\n");
}

function renderSettingsGradleKts(options: CloneProjectOptions): string {
  return [
    "pluginManagement {",
    "    repositories {",
    "        google()",
    "        mavenCentral()",
    "        gradlePluginPortal()",
    "    }",
    "}",
    "dependencyResolutionManagement {",
    "    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)",
    "    repositories {",
    "        google()",
    "        mavenCentral()",
    "    }",
    "}",
    "",
    `rootProject.name = "${escapeKotlinString(options.appName)}"`,
    'include(":app")',
    "",
  ].join("\n");
}

function renderGradleProperties(): string {
  return [
    "org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8",
    "android.useAndroidX=true",
    "kotlin.code.style=official",
    "android.nonTransitiveRClass=true",
    "",
  ].join("\n");
}

function renderBlueprintMarkdown(
  session: StoredSession,
  options: CloneProjectOptions,
  plans: ScreenPlan[],
  permissions: string[],
  endpoints: ReturnType<typeof collectEndpoints>,
): string {
  const lines: string[] = [
    `# Blueprint Proyek Clone — ${options.appName}`,
    "",
    "Dokumen ini dibuat otomatis oleh **REA Studio** dari hasil analisis statis read-only.",
    "Proyek ini adalah **kerangka bersih (clean-room Android Studio Kotlin project)** yang siap dibuka, diedit, dan dikompilasi di Android Studio—bukan APK biner yang dimodifikasi atau ditandatangani ulang.",
    "",
    "## 1. Identitas Proyek",
    `- Artefak sumber: \`${session.name}\``,
    `- Package sumber: \`${session.manifest?.packageName ?? "tidak terdeteksi"}\``,
    `- SHA-256 sumber: \`${session.sha256}\``,
    `- Nama aplikasi baru: **${options.appName}**`,
    `- Package name baru: \`${options.packageName}\``,
    `- Versi: \`${options.versionName}\` (code \`${options.versionCode}\`)`,
    `- SDK: min \`${options.minSdk}\` / target \`${options.targetSdk}\``,
    "",
    "## 2. Layar & Activity yang Direkonstruksi",
  ];

  for (const plan of plans) {
    const src = plan.screen?.activityName ?? "fallback";
    lines.push(
      `- **${plan.className}** (\`res/layout/${plan.layoutName}.xml\`) — sumber: \`${src}\`${plan.isLauncher ? " [Launcher]" : ""}`,
    );
  }

  lines.push("", `## 3. Izin (${permissions.length})`);
  if (permissions.length === 0) {
    lines.push("- Tidak ada izin yang disertakan.");
  } else {
    for (const p of permissions) lines.push(`- \`${p}\``);
  }

  lines.push("", `## 4. Endpoint API yang Terdeteksi (${endpoints.length})`);
  if (endpoints.length === 0) {
    lines.push("- Tidak ada endpoint HTTP/HTTPS valid yang dibuatkan stub Retrofit.");
  } else {
    for (const ep of endpoints) {
      lines.push(`- \`${ep.method} ${ep.originalUrl}\` -> \`ApiService.${ep.fnName}()\``);
    }
  }

  if (session.clonePlan) {
    const ai = session.clonePlan;
    lines.push(
      "",
      "## 5. Rencana Rekonstruksi AI",
      ai.summary,
      "",
      "### Langkah Arsitektur",
      ...ai.architectureSteps.map((step, i) => `${i + 1}. ${step}`),
      "",
      "### Catatan Modul",
      ...ai.moduleNotes.map((m) => `- **${m.module}**: ${m.purpose} (bukti: ${m.sourceEvidence})`),
      "",
      "### Tinjauan Izin",
      ...ai.permissionsReview.map((p) => `- ${p}`),
      "",
      "### Hal yang Perlu Diperhatikan",
      ...ai.caveats.map((c) => `- ${c}`),
    );
  }

  lines.push(
    "",
    "## Cara Membuka & Build di Android Studio",
    "1. Ekstrak file ZIP ini ke folder lokal.",
    "2. Buka folder tersebut menggunakan **Android Studio** (JDK 17).",
    "3. Tunggu Gradle Sync selesai, lalu sesuaikan logika bisnis, desain UI, dan URL server milik Anda sendiri.",
    "4. Gunakan **Build > Build Bundle(s) / APK(s) > Build APK(s)** untuk menghasilkan APK debug milik proyek Anda.",
    "",
    "## Keterbatasan Analisis Statis",
    "- REA bersifat read-only dan tidak memodifikasi bytecode asli maupun menandatangani ulang file biner pihak ketiga.",
    "- File Kotlin yang dihasilkan adalah kerangka kerja berbasis bukti manifest, layout, DEX, dan endpoint jaringan.",
    "",
  );

  return lines.join("\n");
}

export function buildCloneProject(session: StoredSession, rawOptions: unknown): CloneProjectPreview {
  const options = validateCloneOptions(rawOptions, session);
  const rootFolderName = `${sanitizeSlug(options.appName)}-android`;
  const packagePath = options.packageName.replaceAll(".", "/");
  const plans = buildScreenPlans(session);
  const strings = options.includeStrings
    ? collectStringResources(session, options.appName)
    : new Map<string, string>([["app_name", options.appName]]);

  const permissions = options.includePermissions
    ? (session.manifest?.permissions ?? [])
        .filter((p) => ANDROID_PERMISSION_PATTERN.test(p))
        .slice(0, MAX_PERMISSIONS)
    : [];

  const endpoints = options.includeApiStubs ? collectEndpoints(session) : [];
  const warnings: string[] = [];
  if (!session.manifest) {
    warnings.push(
      "Arsip ini tidak memiliki AndroidManifest.xml yang terdekode. Proyek dibuat menggunakan kerangka layar dari file UI yang tersedia.",
    );
  }
  if ((session.simulator?.screens?.length ?? 0) > MAX_SCREENS) {
    warnings.push(`Jumlah layar dibatasi maksimal ${MAX_SCREENS} Activity utama agar proyek tetap ringan.`);
  }
  if (session.dexSummaries.length > 0) {
    warnings.push(
      "Kode Kotlin yang dihasilkan adalah kerangka (stub) hasil rekonstruksi struktur, bukan hasil dekompilasi penuh.",
    );
  }

  const files: CloneGeneratedFile[] = [];
  const seenPaths = new Set<string>();
  const addFile = (
    relPath: string,
    language: CloneGeneratedFile["language"],
    content: string,
    description: string,
  ): void => {
    if (files.length >= MAX_GENERATED_FILES) return;
    const safePath = sanitizeZipPath(relPath);
    if (seenPaths.has(safePath)) return;
    seenPaths.add(safePath);
    files.push({
      path: safePath,
      language,
      content,
      description,
      sizeBytes: byteLength(content),
    });
  };

  addFile("settings.gradle.kts", "gradle", renderSettingsGradleKts(options), "Konfigurasi root Gradle");
  addFile("build.gradle.kts", "gradle", renderRootGradleKts(), "Plugin Android & Kotlin");
  addFile("gradle.properties", "properties", renderGradleProperties(), "Properti build Gradle");
  addFile(
    "app/build.gradle.kts",
    "gradle",
    renderAppGradleKts(options, endpoints.length > 0),
    "Konfigurasi applicationId, SDK, dan dependensi",
  );
  addFile(
    "app/proguard-rules.pro",
    "properties",
    "-keepattributes Signature\n",
    "Aturan dasar ProGuard/R8",
  );
  addFile(
    "app/src/main/AndroidManifest.xml",
    "xml",
    renderManifestXml(options, plans, permissions),
    "Manifest aplikasi baru beserta Activity & izin",
  );
  addFile(
    "app/src/main/res/values/strings.xml",
    "xml",
    renderStringsXml(strings),
    "Nama aplikasi dan sumber teks",
  );
  addFile(
    "app/src/main/res/values/themes.xml",
    "xml",
    renderThemesXml(),
    "Tema Material dasar proyek",
  );

  const screenIdToClass = new Map<string, string>();
  for (const plan of plans) {
    if (plan.screen) screenIdToClass.set(plan.screen.id, plan.className);
  }

  let layoutCount = 0;
  for (const plan of plans) {
    if (options.includeLayouts) {
      addFile(
        `app/src/main/res/layout/${plan.layoutName}.xml`,
        "xml",
        renderLayoutXml(plan, options),
        `Layout XML untuk ${plan.className}`,
      );
      layoutCount += 1;
    }
    addFile(
      `app/src/main/java/${packagePath}/${plan.className}.kt`,
      "kotlin",
      renderActivityKotlin(plan, options, screenIdToClass),
      plan.isLauncher ? "Activity utama (launcher)" : `Activity hasil rekonstruksi untuk ${plan.title}`,
    );
  }

  if (options.includeApiStubs && endpoints.length > 0) {
    addFile(
      `app/src/main/java/${packagePath}/network/ApiService.kt`,
      "kotlin",
      renderApiServiceKotlin(options, endpoints),
      "Interface Retrofit dari endpoint terdeteksi",
    );
    addFile(
      `app/src/main/java/${packagePath}/network/ApiClient.kt`,
      "kotlin",
      renderApiClientKotlin(options, endpoints[0].baseUrl),
      "Konfigurasi klien OkHttp & Retrofit",
    );
  }

  addFile(
    "CLONE_BLUEPRINT.md",
    "markdown",
    renderBlueprintMarkdown(session, options, plans, permissions, endpoints),
    "Dokumentasi proyek dan langkah build Android Studio",
  );

  const totalBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);

  return {
    options,
    rootFolderName,
    files,
    summary: {
      screenCount: plans.length,
      layoutCount,
      stringCount: strings.size,
      endpointCount: endpoints.length,
      permissionCount: permissions.length,
      totalFiles: files.length,
      totalBytes,
    },
    warnings,
    aiPlan: session.clonePlan ?? null,
  };
}

export async function buildCloneProjectZip(
  session: StoredSession,
  rawOptions: unknown,
): Promise<{ fileName: string; bytes: Uint8Array }> {
  const preview = buildCloneProject(session, rawOptions);
  const writer = new Uint8ArrayWriter();
  const zipWriter = new ZipWriter(writer);
  const encoder = new TextEncoder();

  for (const file of preview.files) {
    const entryPath = sanitizeZipPath(`${preview.rootFolderName}/${file.path}`);
    await zipWriter.add(entryPath, new Uint8ArrayReader(encoder.encode(file.content)));
  }

  const bytes = await zipWriter.close();
  return {
    fileName: `${preview.rootFolderName}.zip`,
    bytes,
  };
}
