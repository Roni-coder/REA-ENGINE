import type {
  ManifestComponent,
  ManifestMetaData,
  ManifestSummary,
} from "../shared/types.js";

const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_START_NAMESPACE_TYPE = 0x0100;
const RES_XML_END_NAMESPACE_TYPE = 0x0101;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_END_ELEMENT_TYPE = 0x0103;
const RES_XML_CDATA_TYPE = 0x0104;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;
const RES_XML_TYPE = 0x0003;

const UTF8_FLAG = 1 << 8;

const TYPE_NULL = 0x00;
const TYPE_REFERENCE = 0x01;
const TYPE_ATTRIBUTE = 0x02;
const TYPE_STRING = 0x03;
const TYPE_FLOAT = 0x04;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;
const TYPE_FIRST_COLOR_INT = 0x1c;
const TYPE_LAST_COLOR_INT = 0x1f;

interface ElementNode {
  tag: string;
  attrs: Map<string, string>;
  children: ElementNode[];
}

function readUtf8Length(view: Uint8Array, offset: number): { value: number; next: number } {
  if (offset >= view.length) return { value: 0, next: view.length };
  const first = view[offset];
  if ((first & 0x80) !== 0 && offset + 1 < view.length) {
    return {
      value: ((first & 0x7f) << 8) | view[offset + 1],
      next: offset + 2,
    };
  }
  return { value: first, next: offset + 1 };
}

function parseStringPool(buf: DataView, bytes: Uint8Array, chunkStart: number, chunkSize: number): string[] {
  if (chunkStart + 28 > bytes.length) return [];
  const stringCount = buf.getUint32(chunkStart + 8, true);
  const flags = buf.getUint32(chunkStart + 16, true);
  const stringsStart = buf.getUint32(chunkStart + 20, true);
  const isUtf8 = (flags & UTF8_FLAG) !== 0;

  const safeCount = Math.min(stringCount, 20000);
  const headerSize = buf.getUint16(chunkStart + 2, true);
  const offsetsBase = chunkStart + headerSize;
  const poolBase = chunkStart + stringsStart;
  const chunkEnd = Math.min(chunkStart + chunkSize, bytes.length);

  const decoderUtf8 = new TextDecoder("utf-8", { fatal: false });
  const decoderUtf16 = new TextDecoder("utf-16le", { fatal: false });
  const strings: string[] = [];

  for (let i = 0; i < safeCount; i++) {
    const offPos = offsetsBase + i * 4;
    if (offPos + 4 > chunkEnd) break;
    const rel = buf.getUint32(offPos, true);
    const pos = poolBase + rel;
    if (pos >= chunkEnd) {
      strings.push("");
      continue;
    }

    if (isUtf8) {
      const charLen = readUtf8Length(bytes, pos);
      const byteLen = readUtf8Length(bytes, charLen.next);
      const end = Math.min(byteLen.next + byteLen.value, chunkEnd);
      strings.push(decoderUtf8.decode(bytes.subarray(byteLen.next, end)));
    } else {
      if (pos + 2 > chunkEnd) {
        strings.push("");
        continue;
      }
      let units = buf.getUint16(pos, true);
      let start = pos + 2;
      if ((units & 0x8000) !== 0 && start + 2 <= chunkEnd) {
        units = ((units & 0x7fff) << 16) | buf.getUint16(start, true);
        start += 2;
      }
      const end = Math.min(start + units * 2, chunkEnd);
      strings.push(decoderUtf16.decode(bytes.subarray(start, end)));
    }
  }

  return strings;
}

function getString(pool: string[], index: number): string {
  if (index < 0 || index >= pool.length) return "";
  return pool[index];
}

function formatAttributeValue(
  rawValueIndex: number,
  dataType: number,
  data: number,
  pool: string[],
): string {
  if (rawValueIndex >= 0 && rawValueIndex < pool.length) {
    return pool[rawValueIndex];
  }
  switch (dataType) {
    case TYPE_NULL:
      return "";
    case TYPE_STRING:
      return getString(pool, data);
    case TYPE_REFERENCE:
      return `@0x${(data >>> 0).toString(16).padStart(8, "0")}`;
    case TYPE_ATTRIBUTE:
      return `?0x${(data >>> 0).toString(16).padStart(8, "0")}`;
    case TYPE_INT_DEC:
      return String(data | 0);
    case TYPE_INT_HEX:
      return `0x${(data >>> 0).toString(16)}`;
    case TYPE_INT_BOOLEAN:
      return data !== 0 ? "true" : "false";
    case TYPE_FLOAT: {
      const tmp = new ArrayBuffer(4);
      const dv = new DataView(tmp);
      dv.setUint32(0, data, true);
      return String(dv.getFloat32(0, true));
    }
    default:
      if (dataType >= TYPE_FIRST_COLOR_INT && dataType <= TYPE_LAST_COLOR_INT) {
        return `#${(data >>> 0).toString(16).padStart(8, "0")}`;
      }
      return `0x${(data >>> 0).toString(16)}`;
  }
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function renderXmlNode(node: ElementNode, depth: number): string {
  const indent = "  ".repeat(depth);
  const attrs = [...node.attrs.entries()]
    .map(([k, v]) => `${k}="${escapeXml(v)}"`)
    .join(" ");
  const open = attrs.length > 0 ? `<${node.tag} ${attrs}` : `<${node.tag}`;
  if (node.children.length === 0) {
    return `${indent}${open} />`;
  }
  const inner = node.children.map((c) => renderXmlNode(c, depth + 1)).join("\n");
  return `${indent}${open}>\n${inner}\n${indent}</${node.tag}>`;
}

function parseComponent(node: ElementNode, packageName: string | null): ManifestComponent {
  const rawName = node.attrs.get("android:name") ?? node.attrs.get("name") ?? "(tanpa nama)";
  const fullName =
    rawName.startsWith(".") && packageName ? `${packageName}${rawName}` : rawName;
  const exportedAttr = node.attrs.get("android:exported");
  const exported =
    exportedAttr === "true" ? true : exportedAttr === "false" ? false : undefined;
  const permission = node.attrs.get("android:permission");

  const intentActions: string[] = [];
  const intentCategories: string[] = [];
  let hasMain = false;
  let hasLauncher = false;

  for (const child of node.children) {
    if (child.tag !== "intent-filter") continue;
    let filterMain = false;
    let filterLauncher = false;
    for (const sub of child.children) {
      const subName = sub.attrs.get("android:name") ?? sub.attrs.get("name") ?? "";
      if (sub.tag === "action" && subName) {
        intentActions.push(subName);
        if (subName === "android.intent.action.MAIN") filterMain = true;
      } else if (sub.tag === "category" && subName) {
        intentCategories.push(subName);
        if (subName === "android.intent.category.LAUNCHER") filterLauncher = true;
      }
    }
    if (filterMain && filterLauncher) {
      hasMain = true;
      hasLauncher = true;
    }
  }

  return {
    name: fullName,
    exported,
    permission,
    intentActions: [...new Set(intentActions)],
    intentCategories: [...new Set(intentCategories)],
    isLauncher: hasMain && hasLauncher,
  };
}

function buildSummaryFromRoot(root: ElementNode | null, warnings: string[]): ManifestSummary {
  if (!root) {
    return {
      packageName: null,
      versionName: null,
      versionCode: null,
      minSdkVersion: null,
      targetSdkVersion: null,
      applicationName: null,
      debuggable: null,
      allowBackup: null,
      usesCleartextTraffic: null,
      permissions: [],
      activities: [],
      launcherActivities: [],
      services: [],
      receivers: [],
      providers: [],
      metaData: [],
      decodedXml: "",
      warnings,
    };
  }

  const packageName = root.attrs.get("package") ?? null;
  const versionName = root.attrs.get("android:versionName") ?? null;
  const versionCode = root.attrs.get("android:versionCode") ?? null;

  const permissions: string[] = [];
  const activities: ManifestComponent[] = [];
  const services: ManifestComponent[] = [];
  const receivers: ManifestComponent[] = [];
  const providers: ManifestComponent[] = [];
  const metaData: ManifestMetaData[] = [];

  let minSdkVersion: string | null = null;
  let targetSdkVersion: string | null = null;
  let applicationName: string | null = null;
  let debuggable: boolean | null = null;
  let allowBackup: boolean | null = null;
  let usesCleartextTraffic: boolean | null = null;

  for (const child of root.children) {
    if (child.tag === "uses-sdk") {
      minSdkVersion = child.attrs.get("android:minSdkVersion") ?? minSdkVersion;
      targetSdkVersion = child.attrs.get("android:targetSdkVersion") ?? targetSdkVersion;
    } else if (child.tag === "uses-permission" || child.tag === "uses-permission-sdk-23") {
      const name = child.attrs.get("android:name");
      if (name) permissions.push(name);
    } else if (child.tag === "application") {
      const rawAppName = child.attrs.get("android:name") ?? null;
      applicationName =
        rawAppName && rawAppName.startsWith(".") && packageName
          ? `${packageName}${rawAppName}`
          : rawAppName;
      const dbg = child.attrs.get("android:debuggable");
      if (dbg === "true" || dbg === "false") debuggable = dbg === "true";
      const backup = child.attrs.get("android:allowBackup");
      if (backup === "true" || backup === "false") allowBackup = backup === "true";
      const cleartext = child.attrs.get("android:usesCleartextTraffic");
      if (cleartext === "true" || cleartext === "false") {
        usesCleartextTraffic = cleartext === "true";
      }

      for (const appChild of child.children) {
        if (appChild.tag === "activity" || appChild.tag === "activity-alias") {
          activities.push(parseComponent(appChild, packageName));
        } else if (appChild.tag === "service") {
          services.push(parseComponent(appChild, packageName));
        } else if (appChild.tag === "receiver") {
          receivers.push(parseComponent(appChild, packageName));
        } else if (appChild.tag === "provider") {
          providers.push(parseComponent(appChild, packageName));
        } else if (appChild.tag === "meta-data") {
          const name = appChild.attrs.get("android:name");
          const value =
            appChild.attrs.get("android:value") ??
            appChild.attrs.get("android:resource") ??
            "";
          if (name) metaData.push({ name, value });
        }
      }
    }
  }

  const launcherActivities = activities.filter((a) => a.isLauncher).map((a) => a.name);

  return {
    packageName,
    versionName,
    versionCode,
    minSdkVersion,
    targetSdkVersion,
    applicationName,
    debuggable,
    allowBackup,
    usesCleartextTraffic,
    permissions: [...new Set(permissions)],
    activities,
    launcherActivities,
    services,
    receivers,
    providers,
    metaData: metaData.slice(0, 100),
    decodedXml: `<?xml version="1.0" encoding="utf-8"?>\n${renderXmlNode(root, 0)}`,
    warnings,
  };
}

export function isBinaryAxml(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint16(0, true) === RES_XML_TYPE;
}

export function decodeBinaryAxml(bytes: Uint8Array): ManifestSummary {
  const warnings: string[] = [];
  if (bytes.length < 8) {
    return buildSummaryFromRoot(null, ["Ukuran AndroidManifest.xml terlalu kecil."]);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fileType = view.getUint16(0, true);
  if (fileType !== RES_XML_TYPE) {
    return buildSummaryFromRoot(null, ["Header bukan format biner AXML Android."]);
  }

  const headerSize = view.getUint16(2, true);
  const totalSize = Math.min(view.getUint32(4, true), bytes.length);

  let pool: string[] = [];
  const nsPrefix = new Map<string, string>();
  const stack: ElementNode[] = [];
  let root: ElementNode | null = null;
  let offset = Math.max(8, headerSize);
  let steps = 0;

  while (offset + 8 <= totalSize && steps < 25000) {
    steps++;
    const chunkType = view.getUint16(offset, true);
    const chunkHeaderSize = view.getUint16(offset + 2, true);
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkSize < 8 || offset + chunkSize > totalSize) {
      warnings.push("Beberapa chunk AXML terpotong atau tidak valid.");
      break;
    }

    if (chunkType === RES_STRING_POOL_TYPE) {
      pool = parseStringPool(view, bytes, offset, chunkSize);
    } else if (chunkType === RES_XML_START_NAMESPACE_TYPE && chunkSize >= 24) {
      const prefixIdx = view.getInt32(offset + 16, true);
      const uriIdx = view.getInt32(offset + 20, true);
      const prefix = getString(pool, prefixIdx);
      const uri = getString(pool, uriIdx);
      if (uri) nsPrefix.set(uri, prefix);
    } else if (chunkType === RES_XML_END_NAMESPACE_TYPE) {
      // namespace scope closed
    } else if (chunkType === RES_XML_RESOURCE_MAP_TYPE) {
      // optional resource id table
    } else if (chunkType === RES_XML_CDATA_TYPE) {
      // text node ignored for manifest structure
    } else if (chunkType === RES_XML_START_ELEMENT_TYPE && chunkSize >= 36) {
      const nameIdx = view.getInt32(offset + 20, true);
      const attrStart = view.getUint16(offset + 24, true);
      const attrSize = view.getUint16(offset + 26, true);
      const attrCount = view.getUint16(offset + 28, true);
      const tag = getString(pool, nameIdx) || "element";

      const attrs = new Map<string, string>();
      const attrBase = offset + chunkHeaderSize + Math.max(0, attrStart - 20);
      const entrySize = Math.max(20, attrSize);

      for (let i = 0; i < Math.min(attrCount, 200); i++) {
        const aOff = attrBase + i * entrySize;
        if (aOff + 20 > offset + chunkSize) break;
        const aNsIdx = view.getInt32(aOff, true);
        const aNameIdx = view.getInt32(aOff + 4, true);
        const aRawIdx = view.getInt32(aOff + 8, true);
        const aDataType = view.getUint8(aOff + 15);
        const aData = view.getInt32(aOff + 16, true);

        const attrName = getString(pool, aNameIdx);
        if (!attrName) continue;
        const nsUri = aNsIdx >= 0 ? getString(pool, aNsIdx) : "";
        const prefix =
          nsPrefix.get(nsUri) ||
          (nsUri.includes("schemas.android.com/apk/res/android") ? "android" : "");
        const fullKey = prefix ? `${prefix}:${attrName}` : attrName;
        const val = formatAttributeValue(aRawIdx, aDataType, aData, pool);
        attrs.set(fullKey, val);
      }

      const node: ElementNode = { tag, attrs, children: [] };
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(node);
      } else if (!root) {
        root = node;
      }
      stack.push(node);
    } else if (chunkType === RES_XML_END_ELEMENT_TYPE) {
      if (stack.length > 0) stack.pop();
    }

    offset += chunkSize;
  }

  return buildSummaryFromRoot(root, warnings);
}

export function parsePlainXmlManifest(xmlText: string): ManifestSummary {
  const getAttr = (chunk: string, name: string): string | null => {
    const escaped = name.replace(":", "\\:");
    const match = chunk.match(new RegExp(`${escaped}\\s*=\\s*"([^"]*)"`));
    return match ? match[1] : null;
  };

  const manifestOpen = xmlText.match(/<manifest\b[^>]*>/i)?.[0] ?? "";
  const sdkOpen = xmlText.match(/<uses-sdk\b[^>]*>/i)?.[0] ?? "";
  const appOpen = xmlText.match(/<application\b[^>]*>/i)?.[0] ?? "";
  const packageName = getAttr(manifestOpen, "package");

  const permissions = [...xmlText.matchAll(/<uses-permission(?:-sdk-23)?\b[^>]*android:name\s*=\s*"([^"]+)"/gi)]
    .map((m) => m[1]);

  const parseTagComponents = (tagName: string): ManifestComponent[] => {
    const regex = new RegExp(`<${tagName}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tagName}>)`, "gi");
    const items: ManifestComponent[] = [];
    for (const m of xmlText.matchAll(regex)) {
      const attrs = m[1] ?? "";
      const body = m[2] ?? "";
      const rawName = getAttr(attrs, "android:name") ?? "(tanpa nama)";
      const name = rawName.startsWith(".") && packageName ? `${packageName}${rawName}` : rawName;
      const exp = getAttr(attrs, "android:exported");
      const intentActions = [...body.matchAll(/<action\b[^>]*android:name\s*=\s*"([^"]+)"/gi)].map((a) => a[1]);
      const intentCategories = [...body.matchAll(/<category\b[^>]*android:name\s*=\s*"([^"]+)"/gi)].map((c) => c[1]);
      const isLauncher =
        intentActions.includes("android.intent.action.MAIN") &&
        intentCategories.includes("android.intent.category.LAUNCHER");
      items.push({
        name,
        exported: exp === "true" ? true : exp === "false" ? false : undefined,
        permission: getAttr(attrs, "android:permission") ?? undefined,
        intentActions: [...new Set(intentActions)],
        intentCategories: [...new Set(intentCategories)],
        isLauncher,
      });
    }
    return items;
  };

  const activities = parseTagComponents("activity");
  const services = parseTagComponents("service");
  const receivers = parseTagComponents("receiver");
  const providers = parseTagComponents("provider");
  const metaData = [...xmlText.matchAll(/<meta-data\b([^>]*)\/?>/gi)]
    .map((m) => ({
      name: getAttr(m[1], "android:name") ?? "",
      value: getAttr(m[1], "android:value") ?? getAttr(m[1], "android:resource") ?? "",
    }))
    .filter((m) => m.name.length > 0)
    .slice(0, 100);

  const dbg = getAttr(appOpen, "android:debuggable");
  const backup = getAttr(appOpen, "android:allowBackup");
  const cleartext = getAttr(appOpen, "android:usesCleartextTraffic");

  return {
    packageName,
    versionName: getAttr(manifestOpen, "android:versionName"),
    versionCode: getAttr(manifestOpen, "android:versionCode"),
    minSdkVersion: getAttr(sdkOpen, "android:minSdkVersion"),
    targetSdkVersion: getAttr(sdkOpen, "android:targetSdkVersion"),
    applicationName: getAttr(appOpen, "android:name"),
    debuggable: dbg === "true" ? true : dbg === "false" ? false : null,
    allowBackup: backup === "true" ? true : backup === "false" ? false : null,
    usesCleartextTraffic: cleartext === "true" ? true : cleartext === "false" ? false : null,
    permissions: [...new Set(permissions)],
    activities,
    launcherActivities: activities.filter((a) => a.isLauncher).map((a) => a.name),
    services,
    receivers,
    providers,
    metaData,
    decodedXml: xmlText,
    warnings: [],
  };
}
