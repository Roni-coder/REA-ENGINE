import type {
  DexClassInfo,
  DexSummary,
  ManifestSummary,
  SimulatorAsset,
  SimulatorModel,
  SimulatorScreen,
  SimulatorTheme,
  SimulatorWidget,
  StaticNetworkProfile,
} from "../shared/types.js";
import type { StoredFile } from "./analyzer.js";

const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const MAX_SIMULATOR_ASSETS = 18;
const MAX_WEB_PREVIEW_CHARS = 120_000;

function normalizeAndroidColor(raw: string | undefined, colors: Map<string, string>): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith("@color/")) {
    const key = trimmed.slice("@color/".length).toLowerCase();
    return colors.get(key);
  }
  if (!HEX_COLOR_PATTERN.test(trimmed)) return undefined;
  if (trimmed.length === 4 || trimmed.length === 5) {
    const chars = trimmed.slice(1).split("");
    if (chars.length === 3) {
      return `#${chars.map((c) => c + c).join("")}`.toUpperCase();
    }
    const rgb = chars.slice(1).map((c) => c + c).join("");
    return `#${rgb}`.toUpperCase();
  }
  if (trimmed.length === 9) {
    const alpha = Number.parseInt(trimmed.slice(1, 3), 16);
    if (alpha === 0) return "transparent";
    return `#${trimmed.slice(3)}`.toUpperCase();
  }
  return trimmed.toUpperCase();
}

function parseColorResources(files: StoredFile[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of files) {
    if (!f.hasTextContent || !f.content) continue;
    const lower = f.path.toLowerCase();
    if (!lower.includes("res/values") && !lower.endsWith("colors.xml") && !lower.endsWith("themes.xml") && !lower.endsWith("styles.xml")) {
      continue;
    }
    for (const m of f.content.matchAll(/<color\b[^>]*name\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/color>/gi)) {
      const key = m[1].trim().toLowerCase();
      const val = normalizeAndroidColor(m[2].replace(/<[^>]+>/g, "").trim(), map);
      if (key && val && !map.has(key)) {
        map.set(key, val);
      }
    }
    for (const m of f.content.matchAll(/<item\b[^>]*name\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/item>/gi)) {
      const key = m[1].trim().toLowerCase();
      const rawVal = m[2].replace(/<[^>]+>/g, "").trim();
      if (/color|background|accent|primary|status/i.test(key)) {
        const resolved = normalizeAndroidColor(rawVal, map);
        if (resolved && !map.has(key)) {
          map.set(key, resolved);
        }
      }
    }
  }
  return map;
}

function parseStringResources(files: StoredFile[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of files) {
    if (!f.hasTextContent || !f.content) continue;
    const lower = f.path.toLowerCase();
    if (!lower.endsWith("strings.xml") && !lower.includes("res/values")) continue;
    for (const m of f.content.matchAll(/<string\b[^>]*name\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/string>/gi)) {
      const key = m[1].trim();
      const val = m[2].replace(/<[^>]+>/g, "").trim();
      if (key && val && !map.has(key)) {
        map.set(key, val.slice(0, 80));
      }
    }
  }
  return map;
}

function resolveText(raw: string | undefined, strings: Map<string, string>): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (trimmed.startsWith("@string/")) {
    const key = trimmed.slice("@string/".length);
    return strings.get(key) ?? key.replaceAll("_", " ");
  }
  if (trimmed.startsWith("@0x")) return "";
  return trimmed;
}

function assetBaseKey(filePath: string): string {
  const name = filePath.split("/").pop() ?? filePath;
  return name.replace(/\.9\.png$/i, "").replace(/\.[^.]+$/, "").toLowerCase();
}

function classifyAssetKind(filePath: string): SimulatorAsset["kind"] {
  const lower = filePath.toLowerCase();
  if (lower.includes("mipmap") || /ic_launcher|app_icon|launcher_icon/.test(lower)) return "icon";
  if (lower.includes("drawable")) return "drawable";
  return "asset";
}

function buildAssetsIndex(imageAssets: Map<string, string>): {
  list: SimulatorAsset[];
  byKey: Map<string, string>;
  appIconDataUrl?: string;
} {
  const entries = [...imageAssets.entries()].map(([path, dataUrl]) => {
    const lower = path.toLowerCase();
    let score = 0;
    if (/ic_launcher(_round)?\.(png|webp|jpg|jpeg)$/i.test(lower)) score += 100;
    if (/app_icon|icon|logo|brand|splash/i.test(lower)) score += 50;
    if (lower.includes("xxxhdpi")) score += 12;
    else if (lower.includes("xxhdpi")) score += 10;
    else if (lower.includes("xhdpi")) score += 8;
    else if (lower.includes("hdpi")) score += 6;
    if (lower.includes("mipmap")) score += 15;
    if (lower.includes("drawable")) score += 10;
    return { path, dataUrl, key: assetBaseKey(path), kind: classifyAssetKind(path), score };
  });

  entries.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const byKey = new Map<string, string>();
  const list: SimulatorAsset[] = [];
  const seenKeys = new Set<string>();

  for (const e of entries) {
    if (!byKey.has(e.key)) {
      byKey.set(e.key, e.dataUrl);
    }
    if (list.length < MAX_SIMULATOR_ASSETS && !seenKeys.has(e.key)) {
      seenKeys.add(e.key);
      list.push({
        key: e.key,
        path: e.path,
        dataUrl: e.dataUrl,
        kind: e.kind,
      });
    }
  }

  const iconCandidate =
    entries.find((e) => /ic_launcher(_round)?\.(png|webp|jpg|jpeg)$/i.test(e.path)) ??
    entries.find((e) => /ic_launcher|app_icon|logo/i.test(e.key)) ??
    entries.find((e) => e.kind === "icon");

  return {
    list,
    byKey,
    appIconDataUrl: iconCandidate?.dataUrl,
  };
}

function buildTheme(
  colors: Map<string, string>,
  appIconDataUrl?: string,
): SimulatorTheme {
  const pick = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      const val = colors.get(k.toLowerCase());
      if (val && val !== "transparent") return val;
    }
    return undefined;
  };

  const primaryColor =
    pick("colorprimary", "primary", "purple_500", "md_theme_light_primary", "brand_primary", "color_primary") ??
    "#1D4ED8";
  const primaryDarkColor =
    pick("colorprimarydark", "colorprimaryvariant", "android:statusbarcolor", "purple_700", "primary_dark") ??
    primaryColor;
  const accentColor =
    pick("coloraccent", "colorsecondary", "teal_200", "md_theme_light_secondary", "accent") ??
    primaryColor;
  const backgroundColor =
    pick("android:windowbackground", "windowbackground", "background", "colorbackground", "md_theme_light_background", "screen_bg") ??
    "#F8FAFC";
  const textColor =
    pick("text_primary", "coloronsurface", "md_theme_light_onsurface", "text_color") ??
    "#0F172A";

  return {
    primaryColor,
    primaryDarkColor,
    accentColor,
    backgroundColor,
    textColor,
    appIconDataUrl,
  };
}

function detectEngineHint(
  files: StoredFile[],
  hasXmlLayouts: boolean,
  hasWebHtml: boolean,
): SimulatorModel["engineHint"] {
  const paths = files.map((f) => f.path.toLowerCase());
  const has = (needle: string) => paths.some((p) => p.includes(needle));
  if (has("libflutter.so") || has("libapp.so") || has("flutter_assets/")) return "flutter";
  if (has("libil2cpp.so") || has("libunity.so") || has("global-metadata.dat")) return "unity";
  if (has("index.android.bundle") || has("libhermes.so")) return "react-native";
  if (has("assets/www/index.html") || (hasWebHtml && paths.some((p) => p.endsWith("androidmanifest.xml")))) {
    return "webview";
  }
  const hasComposeHints = files.some(
    (f) =>
      f.hasTextContent &&
      /androidx\.compose|@composable/i.test(f.content.slice(0, 6000)),
  );
  if (hasComposeHints && !hasXmlLayouts) return "jetpack-compose";
  if (hasXmlLayouts) return "native-xml";
  if (hasWebHtml) return "webview";
  return "generic";
}

function findWebPreviewHtml(files: StoredFile[]): string | undefined {
  const candidates = files.filter(
    (f) => f.hasTextContent && f.content && f.extension === "html",
  );
  if (candidates.length === 0) return undefined;
  const preferred =
    candidates.find((f) => /(?:assets\/www\/|public\/|^)index\.html$/i.test(f.path)) ??
    candidates.find((f) => f.name.toLowerCase() === "index.html") ??
    candidates[0];
  if (!preferred) return undefined;
  return preferred.content.slice(0, MAX_WEB_PREVIEW_CHARS);
}

function readAttr(attrs: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = attrs.match(new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*"([^"]*)"`, "i"));
  return m ? m[1] : undefined;
}

function cleanAndroidId(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return raw.replace(/^@\+?id\//, "").trim() || undefined;
}

function resolveDrawableRef(
  raw: string | undefined,
  byKey: Map<string, string>,
): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim().toLowerCase();
  const match = clean.match(/^@(?:drawable|mipmap)\/([a-z0-9_.-]+)$/i);
  if (match) {
    return byKey.get(match[1].toLowerCase());
  }
  return undefined;
}

function humanizeName(raw: string): string {
  const short = raw.split(".").pop()?.split("/").pop() ?? raw;
  return short
    .replace(/\.(xml|tsx?|jsx?|html|kt|java|smali)$/i, "")
    .replace(/^(activity|fragment|layout|screen|page)_/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function classifyWidget(tag: string): SimulatorWidget["widgetType"] | null {
  const t = tag.split(".").pop()?.toLowerCase() ?? "";
  if (/(button|fab|floatingactionbutton|chip|imagebutton|materialbutton)/.test(t)) return "button";
  if (/(edittext|textinputedittext|searchview|autocompletetextview)/.test(t)) return "input";
  if (/(switch|checkbox|radiobutton|togglebutton)/.test(t)) return "switch";
  if (/(recyclerview|listview|gridview|viewpager)/.test(t)) return "list";
  if (/(bottomnavigation|navigationview|tablayout|toolbar|menu)/.test(t)) return "nav";
  if (/(imageview|circleimage|lottie)/.test(t)) return "image";
  if (/(textview|materialtextview)/.test(t)) return "text";
  return null;
}

function tokenize(...values: Array<string | undefined>): string[] {
  const out = new Set<string>();
  for (const v of values) {
    if (!v) continue;
    for (const tok of v.toLowerCase().split(/[^a-z0-9]+/)) {
      if (tok.length >= 3 && !["android", "layout", "view", "text", "btn", "activity", "fragment", "main", "com", "app", "org"].includes(tok)) {
        out.add(tok);
      }
    }
  }
  return [...out];
}

function findMatchingDexClasses(dexSummaries: DexSummary[], activityName: string): DexClassInfo[] {
  const short = activityName.split(".").pop()?.toLowerCase() ?? "";
  const matched: DexClassInfo[] = [];
  for (const dex of dexSummaries) {
    for (const cls of dex.classes) {
      const clsLower = cls.name.toLowerCase();
      if (
        clsLower === activityName.toLowerCase() ||
        (short.length >= 3 && clsLower.endsWith(`.${short}`)) ||
        (short.length >= 4 && clsLower.includes(short))
      ) {
        matched.push(cls);
        if (matched.length >= 4) return matched;
      }
    }
  }
  return matched;
}

function parseLayoutWidgets(
  file: StoredFile,
  strings: Map<string, string>,
  colors: Map<string, string>,
  assetByKey: Map<string, string>,
  endpoints: StaticNetworkProfile["endpoints"],
  dexClasses: DexClassInfo[],
): { widgets: SimulatorWidget[]; toolsContext?: string; rootBackground?: string } {
  const widgets: SimulatorWidget[] = [];
  let toolsContext: string | undefined;
  let rootBackground: string | undefined;
  const xml = file.content;
  if (!xml) return { widgets };

  const ctxMatch = xml.match(/\btools:context\s*=\s*"([^"]+)"/i);
  if (ctxMatch) toolsContext = ctxMatch[1];

  const rootMatch = xml.match(/<(?!\?|!)[A-Za-z0-9_.$]+\b([^>]*?)>/);
  if (rootMatch) {
    rootBackground = normalizeAndroidColor(readAttr(rootMatch[1] ?? "", "android:background"), colors);
  }

  const allMethods = dexClasses.flatMap((c) => c.methods.map((m) => `${c.name.split(".").pop()}.${m.name}()`));

  for (const m of xml.matchAll(/<([A-Za-z0-9_.$]+)\b([^>]*?)\/?>/g)) {
    if (widgets.length >= 20) break;
    const tag = m[1];
    if (tag.startsWith("/") || tag.startsWith("?") || tag.startsWith("!")) continue;
    const widgetType = classifyWidget(tag);
    if (!widgetType) continue;

    const attrs = m[2] ?? "";
    const androidId = cleanAndroidId(readAttr(attrs, "android:id"));
    const rawText = resolveText(readAttr(attrs, "android:text"), strings);
    const rawHint = resolveText(readAttr(attrs, "android:hint"), strings);
    const rawDesc = resolveText(readAttr(attrs, "android:contentDescription"), strings);
    const onClick = readAttr(attrs, "android:onClick");

    const textColor = normalizeAndroidColor(readAttr(attrs, "android:textColor"), colors);
    const bgColor = normalizeAndroidColor(
      readAttr(attrs, "android:backgroundTint") ?? readAttr(attrs, "app:backgroundTint") ?? readAttr(attrs, "android:background"),
      colors,
    );
    const textSize = readAttr(attrs, "android:textSize");
    const textStyle = readAttr(attrs, "android:textStyle");
    const gravity = readAttr(attrs, "android:gravity") ?? readAttr(attrs, "android:layout_gravity");
    const align: SimulatorWidget["align"] = gravity
      ? /center/i.test(gravity)
        ? "center"
        : /right|end/i.test(gravity)
          ? "right"
          : "left"
      : undefined;

    const srcRef =
      readAttr(attrs, "android:src") ??
      readAttr(attrs, "app:srcCompat") ??
      readAttr(attrs, "android:background");
    let imageDataUrl = widgetType === "image" ? resolveDrawableRef(srcRef, assetByKey) : undefined;
    if (widgetType === "image" && !imageDataUrl && androidId) {
      const idTokens = tokenize(androidId);
      for (const [k, url] of assetByKey) {
        if (idTokens.some((t) => k.includes(t))) {
          imageDataUrl = url;
          break;
        }
      }
    }

    const label =
      rawText ||
      rawDesc ||
      rawHint ||
      (androidId ? humanizeName(androidId) : humanizeName(tag));

    const tokens = tokenize(androidId, label, onClick);
    const matchingMethods = onClick
      ? [`${onClick}()`]
      : allMethods
          .filter((sig) => tokens.some((t) => sig.toLowerCase().includes(t)))
          .slice(0, 4);

    if (matchingMethods.length === 0 && widgetType === "button") {
      const clickFallback = allMethods.filter((sig) => /(click|submit|login|send|load|fetch|save|open)/i.test(sig));
      matchingMethods.push(...clickFallback.slice(0, 2));
    }

    const matchedUrls = endpoints
      .filter((ep) =>
        tokens.some(
          (t) =>
            ep.url.toLowerCase().includes(t) ||
            ep.sourceFile.toLowerCase().includes(t),
        ),
      )
      .map((ep) => `${ep.methodHint ? `${ep.methodHint} ` : ""}${ep.url}`)
      .slice(0, 4);

    const linkedFiles = [file.path];
    for (const ep of endpoints) {
      if (
        tokens.some((t) => ep.sourceFile.toLowerCase().includes(t)) &&
        !linkedFiles.includes(ep.sourceFile) &&
        linkedFiles.length < 4
      ) {
        linkedFiles.push(ep.sourceFile);
      }
    }

    widgets.push({
      id: `${file.path}::${androidId ?? widgets.length}`,
      widgetType,
      rawTag: tag.split(".").pop() ?? tag,
      androidId,
      label: label.slice(0, 64),
      hint: rawHint || undefined,
      onClick: onClick || undefined,
      sourceFile: file.path,
      basis: onClick ? "observation" : matchingMethods.length > 0 ? "derivation" : "inference",
      codeHandlers: matchingMethods,
      linkedFiles,
      networkEndpoints: matchedUrls,
      imageDataUrl,
      textColor: textColor && textColor !== "transparent" ? textColor : undefined,
      backgroundColor: bgColor && bgColor !== "transparent" ? bgColor : undefined,
      textSize: textSize && /^\d+(?:\.\d+)?(?:sp|dp|px)$/i.test(textSize.trim()) ? textSize.trim() : undefined,
      textBold: textStyle ? /bold/i.test(textStyle) : undefined,
      align,
    });
  }

  return { widgets, toolsContext, rootBackground };
}

function buildFallbackAndroidWidgets(
  activityName: string,
  screenFile: string,
  dexClasses: DexClassInfo[],
  endpoints: StaticNetworkProfile["endpoints"],
  network: StaticNetworkProfile,
  appIconDataUrl?: string,
): SimulatorWidget[] {
  const widgets: SimulatorWidget[] = [];
  const short = activityName.split(".").pop() ?? activityName;
  const methods = dexClasses.flatMap((c) => c.methods);

  if (appIconDataUrl) {
    widgets.push({
      id: `${activityName}::icon`,
      widgetType: "image",
      rawTag: "ImageView",
      label: `Ikon ${humanizeName(short)}`,
      sourceFile: screenFile,
      basis: "observation",
      codeHandlers: [],
      linkedFiles: [screenFile],
      networkEndpoints: [],
      imageDataUrl: appIconDataUrl,
    });
  }

  widgets.push({
    id: `${activityName}::header`,
    widgetType: "text",
    rawTag: "Activity",
    label: `Layar ${humanizeName(short)}`,
    sourceFile: screenFile,
    basis: "observation",
    codeHandlers: methods.slice(0, 3).map((m) => `${short}.${m.name}()`),
    linkedFiles: [screenFile],
    networkEndpoints: [],
    textBold: true,
    align: "center",
  });

  const interactiveMethods = methods
    .filter((m) => !["<init>", "<clinit>", "toString", "hashCode", "equals"].includes(m.name))
    .slice(0, 6);

  for (const m of interactiveMethods) {
    const tokens = tokenize(m.name);
    const urls = endpoints
      .filter((ep) => tokens.some((t) => ep.url.toLowerCase().includes(t)))
      .map((ep) => `${ep.methodHint ? `${ep.methodHint} ` : ""}${ep.url}`)
      .slice(0, 3);
    const isInput = /(input|query|search|email|password|text)/i.test(m.name);
    const isBtn = /(click|submit|login|register|send|fetch|load|save|open|start|refresh|btn|on[A-Z])/i.test(m.name);
    widgets.push({
      id: `${activityName}::method::${m.name}`,
      widgetType: isInput ? "input" : isBtn ? "button" : "list",
      rawTag: "DEX Method",
      label: humanizeName(m.name),
      hint: isInput ? `Masukkan ${humanizeName(m.name).toLowerCase()}...` : undefined,
      sourceFile: screenFile,
      basis: "derivation",
      codeHandlers: [`${m.className.split(".").pop()}.${m.signature}`],
      linkedFiles: [screenFile],
      networkEndpoints: urls,
    });
  }

  if (widgets.length <= 2) {
    const chain = network.callChains[0];
    widgets.push({
      id: `${activityName}::action`,
      widgetType: "button",
      rawTag: "Aksi Utama",
      label: endpoints.length > 0 ? "Muat Data dari Server" : "Jalankan Aksi Layar",
      sourceFile: screenFile,
      basis: "inference",
      codeHandlers: chain ? [...chain.dataLayer.slice(0, 2), ...chain.networkLayer.slice(0, 2)] : [`${short}.onCreate()`],
      linkedFiles: chain ? chain.files.slice(0, 3) : [screenFile],
      networkEndpoints: endpoints.slice(0, 3).map((e) => `${e.methodHint ? `${e.methodHint} ` : ""}${e.url}`),
    });
  }

  return widgets;
}

function buildWebScreenWidgets(
  file: StoredFile,
  endpoints: StaticNetworkProfile["endpoints"],
): SimulatorWidget[] {
  const widgets: SimulatorWidget[] = [];
  const text = file.content || "";
  if (!text) return widgets;

  for (const m of text.matchAll(/<button\b[^>]*>([\s\S]{1,80}?)<\/button>/gi)) {
    if (widgets.length >= 10) break;
    const label = m[1].replace(/<[^>]+>/g, "").replace(/\{[^}]*\}/g, "").trim();
    if (!label) continue;
    const tokens = tokenize(label);
    widgets.push({
      id: `${file.path}::btn::${widgets.length}`,
      widgetType: "button",
      rawTag: "button",
      label: label.slice(0, 48),
      sourceFile: file.path,
      basis: "observation",
      codeHandlers: file.symbols.slice(0, 3),
      linkedFiles: [file.path],
      networkEndpoints: endpoints
        .filter((e) => e.sourceFile === file.path || tokens.some((t) => e.url.toLowerCase().includes(t)))
        .map((e) => `${e.methodHint ? `${e.methodHint} ` : ""}${e.url}`)
        .slice(0, 3),
    });
  }

  for (const m of text.matchAll(/<input\b([^>]*)\/?>/gi)) {
    if (widgets.length >= 14) break;
    const attrs = m[1] ?? "";
    const placeholder = readAttr(attrs, "placeholder") ?? readAttr(attrs, "aria-label") ?? "Input";
    widgets.push({
      id: `${file.path}::inp::${widgets.length}`,
      widgetType: "input",
      rawTag: "input",
      label: placeholder.slice(0, 48),
      hint: placeholder.slice(0, 48),
      sourceFile: file.path,
      basis: "observation",
      codeHandlers: file.symbols.slice(0, 2),
      linkedFiles: [file.path],
      networkEndpoints: [],
    });
  }

  if (widgets.length === 0) {
    for (const sym of file.symbols.slice(0, 5)) {
      widgets.push({
        id: `${file.path}::sym::${sym}`,
        widgetType: "button",
        rawTag: "symbol",
        label: humanizeName(sym.replace(/^(fn|class|const)\s+/, "")),
        sourceFile: file.path,
        basis: "derivation",
        codeHandlers: [sym],
        linkedFiles: [file.path],
        networkEndpoints: file.urls.slice(0, 3),
      });
    }
  }

  return widgets;
}

function linkNavigationTargets(screens: SimulatorScreen[]): void {
  const index = screens.map((s) => ({
    id: s.id,
    tokens: tokenize(s.title, s.activityName, s.layoutFile),
  }));

  for (const screen of screens) {
    for (const w of screen.widgets) {
      if (w.widgetType !== "button" && w.widgetType !== "nav" && w.widgetType !== "list") continue;
      const wt = tokenize(w.label, w.androidId, w.onClick);
      if (wt.length === 0) continue;
      let best: { id: string; score: number } | null = null;
      for (const candidate of index) {
        if (candidate.id === screen.id) continue;
        const score = candidate.tokens.filter((t) => wt.includes(t)).length;
        if (score > 0 && (!best || score > best.score)) {
          best = { id: candidate.id, score };
        }
      }
      if (best) {
        w.targetScreenId = best.id;
      }
    }
  }
}

export function buildSimulatorModel(
  sessionName: string,
  manifest: ManifestSummary | null,
  dexSummaries: DexSummary[],
  files: StoredFile[],
  network: StaticNetworkProfile,
  imageAssets: Map<string, string> = new Map(),
): SimulatorModel {
  const strings = parseStringResources(files);
  const colors = parseColorResources(files);
  const { list: assets, byKey: assetByKey, appIconDataUrl } = buildAssetsIndex(imageAssets);
  const theme = buildTheme(colors, appIconDataUrl);

  const appName =
    strings.get("app_name") ??
    manifest?.packageName?.split(".").pop() ??
    sessionName;

  const layoutFiles = files.filter(
    (f) =>
      f.hasTextContent &&
      f.path.toLowerCase().includes("res/layout") &&
      f.path.toLowerCase().endsWith(".xml"),
  );
  const webPreviewHtml = findWebPreviewHtml(files);
  const engineHint = detectEngineHint(files, layoutFiles.length > 0, Boolean(webPreviewHtml));
  const manifestPath = files.find((f) => f.category === "manifest")?.path;
  const endpoints = network.endpoints ?? [];
  const screens: SimulatorScreen[] = [];
  const usedLayouts = new Set<string>();

  if (manifest && manifest.activities.length > 0) {
    const ordered = [...manifest.activities].sort(
      (a, b) => Number(Boolean(b.isLauncher)) - Number(Boolean(a.isLauncher)),
    );

    for (const act of ordered.slice(0, 12)) {
      const short = act.name.split(".").pop() ?? act.name;
      const shortTokens = tokenize(short);
      const dexClasses = findMatchingDexClasses(dexSummaries, act.name);

      const shortStem = short
        .replace(/Activity$/i, "")
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      const layout =
        layoutFiles.find((lf) => lf.content.includes(short) || lf.content.includes(act.name)) ??
        layoutFiles.find((lf) => {
          if (!shortStem) return false;
          const lfStem = lf.name.replace(/\.xml$/i, "").toLowerCase();
          return (
            lfStem === `activity_${shortStem}` ||
            lfStem === `${shortStem}_activity` ||
            lfStem === `content_${shortStem}` ||
            lfStem === shortStem
          );
        }) ??
        layoutFiles.find((lf) => {
          const lt = tokenize(lf.name);
          return shortTokens.some((t) => lt.includes(t));
        });

      let widgets: SimulatorWidget[] = [];
      let rootBackground: string | undefined;
      if (layout) {
        usedLayouts.add(layout.path);
        const parsed = parseLayoutWidgets(layout, strings, colors, assetByKey, endpoints, dexClasses);
        widgets = parsed.widgets;
        rootBackground = parsed.rootBackground;
      }
      if (widgets.length === 0) {
        const srcFile =
          files.find((f) => f.path.toLowerCase().includes(short.toLowerCase()))?.path ??
          dexSummaries[0]?.fileName ??
          manifestPath ??
          layout?.path ??
          "";
        widgets = buildFallbackAndroidWidgets(
          act.name,
          srcFile,
          dexClasses,
          endpoints,
          network,
          appIconDataUrl,
        );
      }

      const sourceFile =
        files.find(
          (f) =>
            (f.extension === "kt" || f.extension === "java" || f.extension === "smali") &&
            f.name.toLowerCase().includes(short.toLowerCase()),
        )?.path ??
        dexSummaries[0]?.fileName ??
        manifestPath;

      const lifecycleMethods = dexClasses
        .flatMap((c) => c.methods.map((m) => `${c.name.split(".").pop()}.${m.name}()`))
        .slice(0, 8);

      const relatedFiles = [...new Set([layout?.path, sourceFile, manifestPath].filter((x): x is string => Boolean(x)))];
      const relatedEndpoints = endpoints
        .filter((e) => shortTokens.some((t) => e.url.toLowerCase().includes(t) || e.sourceFile.toLowerCase().includes(t)))
        .map((e) => `${e.methodHint ? `${e.methodHint} ` : ""}${e.url}`)
        .slice(0, 6);

      screens.push({
        id: `act::${act.name}`,
        title: humanizeName(short) || short,
        subtitle: act.isLauncher ? "Launcher Utama" : "Activity",
        activityName: act.name,
        isLauncher: Boolean(act.isLauncher),
        exported: act.exported,
        layoutFile: layout?.path,
        sourceFile,
        basis: layout ? "observation" : "derivation",
        backgroundColor: rootBackground && rootBackground !== "transparent" ? rootBackground : undefined,
        widgets,
        lifecycleMethods: lifecycleMethods.length > 0 ? lifecycleMethods : [`${short}.onCreate(Bundle)`],
        relatedFiles,
        relatedEndpoints,
        permissionsUsed: manifest.permissions.slice(0, 8),
      });
    }
  }

  for (const lf of layoutFiles) {
    if (usedLayouts.has(lf.path) || screens.length >= 16) continue;
    const { widgets, toolsContext, rootBackground } = parseLayoutWidgets(
      lf,
      strings,
      colors,
      assetByKey,
      endpoints,
      [],
    );
    if (widgets.length === 0) continue;
    screens.push({
      id: `layout::${lf.path}`,
      title: humanizeName(lf.name),
      subtitle: "Layout XML",
      activityName: toolsContext ?? lf.name,
      isLauncher: screens.length === 0,
      layoutFile: lf.path,
      sourceFile: lf.path,
      basis: "observation",
      backgroundColor: rootBackground && rootBackground !== "transparent" ? rootBackground : undefined,
      widgets,
      lifecycleMethods: [],
      relatedFiles: [lf.path],
      relatedEndpoints: [],
      permissionsUsed: manifest?.permissions.slice(0, 5) ?? [],
    });
  }

  const engineNote =
    engineHint === "flutter"
      ? "APK ini terdeteksi menggunakan Flutter (UI dikompilasi ke libapp.so), sehingga ikon dan aset asli tetap ditampilkan, namun tampilan runtime pixel-persis memerlukan perangkat/emulator Android."
      : engineHint === "unity"
        ? "APK ini terdeteksi menggunakan Unity (UI/scene dirender secara native), sehingga ikon dan aset asli ditampilkan sementara simulasi layar mengikuti struktur Activity & aset."
        : engineHint === "react-native"
          ? "APK ini terdeteksi menggunakan React Native (UI berada di index.android.bundle), sehingga ikon, warna tema, dan aset asli ditampilkan bersama peta Activity."
          : engineHint === "jetpack-compose"
            ? "APK ini terindikasi menggunakan Jetpack Compose (UI ditulis di Kotlin/DEX tanpa XML layout tradisional). Ikon, warna tema, dan aset asli diekstrak langsung dari APK."
            : engineHint === "webview" && webPreviewHtml
              ? "Ditemukan halaman HTML asli di dalam arsip. Anda dapat beralih ke mode Tampilan HTML Asli (sandbox aman tanpa eksekusi skrip) atau Peta Interaktif."
              : "Layar simulasi memuat ikon asli, warna tema (colors.xml/themes.xml), aset gambar drawable/mipmap, dan gaya widget langsung dari layout XML APK. Eksekusi bytecode penuh tetap memerlukan emulator/perangkat Android.";

  if (screens.length > 0) {
    linkNavigationTargets(screens);
    return {
      appName,
      packageName: manifest?.packageName ?? null,
      kind: "android",
      engineHint,
      note: engineNote,
      theme,
      assets,
      webPreviewHtml,
      screens,
    };
  }

  const uiCandidates = files.filter(
    (f) =>
      f.hasTextContent &&
      (f.extension === "html" ||
        f.extension === "tsx" ||
        f.extension === "jsx" ||
        f.extension === "vue" ||
        f.extension === "svelte"),
  );

  for (const f of uiCandidates.slice(0, 10)) {
    const widgets = buildWebScreenWidgets(f, endpoints);
    if (widgets.length === 0) continue;
    screens.push({
      id: `web::${f.path}`,
      title: humanizeName(f.name),
      subtitle: "Komponen / Halaman UI",
      activityName: f.path,
      isLauncher: screens.length === 0,
      sourceFile: f.path,
      basis: "derivation",
      widgets,
      lifecycleMethods: f.symbols.slice(0, 6),
      relatedFiles: [f.path],
      relatedEndpoints: f.urls.slice(0, 5),
      permissionsUsed: [],
    });
  }

  linkNavigationTargets(screens);
  return {
    appName,
    packageName: manifest?.packageName ?? null,
    kind: screens.length > 0 ? "web" : "generic",
    engineHint,
    note:
      screens.length > 0
        ? engineNote
        : "Belum ditemukan file Activity, layout XML, atau halaman UI untuk disimulasikan secara interaktif.",
    theme,
    assets,
    webPreviewHtml,
    screens,
  };
}
