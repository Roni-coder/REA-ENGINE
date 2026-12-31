import type {
  DexClassInfo,
  DexFieldInfo,
  DexMethodInfo,
  DexPackageStat,
  DexSummary,
} from "../shared/types.js";

const MAX_STRINGS = 40000;
const MAX_CLASSES_PARSED = 1500;
const MAX_METHODS_PER_CLASS = 80;
const MAX_FIELDS_PER_CLASS = 60;

function readUleb128(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < bytes.length && shift < 35) {
    const byte = bytes[pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value: result >>> 0, next: pos };
}

function readMutf8(bytes: Uint8Array, offset: number): string {
  const lenInfo = readUleb128(bytes, offset);
  let pos = lenInfo.next;
  const maxBytes = Math.min(bytes.length, pos + Math.max(lenInfo.value * 3 + 4, 4096));
  const out: number[] = [];
  while (pos < maxBytes && out.length < 4096) {
    const b = bytes[pos++];
    if (b === 0) break;
    out.push(b);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(out));
}

export function descriptorToName(descriptor: string): string {
  if (!descriptor) return "";
  if (descriptor.startsWith("[")) {
    return `${descriptorToName(descriptor.slice(1))}[]`;
  }
  if (descriptor.startsWith("L") && descriptor.endsWith(";")) {
    return descriptor.slice(1, -1).replaceAll("/", ".");
  }
  switch (descriptor) {
    case "V":
      return "void";
    case "Z":
      return "boolean";
    case "B":
      return "byte";
    case "S":
      return "short";
    case "C":
      return "char";
    case "I":
      return "int";
    case "J":
      return "long";
    case "F":
      return "float";
    case "D":
      return "double";
    default:
      return descriptor;
  }
}

function packageOf(className: string): string {
  const idx = className.lastIndexOf(".");
  return idx > 0 ? className.slice(0, idx) : "(default)";
}

export function isDexFile(bytes: Uint8Array): boolean {
  if (bytes.length < 112) return false;
  return (
    bytes[0] === 0x64 &&
    bytes[1] === 0x65 &&
    bytes[2] === 0x78 &&
    bytes[3] === 0x0a &&
    bytes[7] === 0x00
  );
}

export function parseDex(fileName: string, bytes: Uint8Array): DexSummary {
  const warnings: string[] = [];
  if (!isDexFile(bytes)) {
    return {
      fileName,
      version: "unknown",
      fileSize: bytes.length,
      checksum: "",
      stringCount: 0,
      typeCount: 0,
      protoCount: 0,
      fieldCount: 0,
      methodCount: 0,
      classCount: 0,
      packages: [],
      classes: [],
      classesTruncated: false,
      urls: [],
      interestingStrings: [],
      warnings: ["Header file bukan format Dalvik DEX yang valid."],
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = new TextDecoder("ascii").decode(bytes.subarray(4, 7));
  const checksum = `0x${view.getUint32(8, true).toString(16).padStart(8, "0")}`;
  const declaredSize = view.getUint32(32, true);

  const stringIdsSize = view.getUint32(56, true);
  const stringIdsOff = view.getUint32(60, true);
  const typeIdsSize = view.getUint32(64, true);
  const typeIdsOff = view.getUint32(68, true);
  const protoIdsSize = view.getUint32(72, true);
  const protoIdsOff = view.getUint32(76, true);
  const fieldIdsSize = view.getUint32(80, true);
  const fieldIdsOff = view.getUint32(84, true);
  const methodIdsSize = view.getUint32(88, true);
  const methodIdsOff = view.getUint32(92, true);
  const classDefsSize = view.getUint32(96, true);
  const classDefsOff = view.getUint32(100, true);

  if (declaredSize > bytes.length) {
    warnings.push("File DEX terlihat terpotong terhadap ukuran header.");
  }

  const safeStrCount = Math.min(stringIdsSize, MAX_STRINGS);
  const strings: string[] = [];
  for (let i = 0; i < safeStrCount; i++) {
    const offPos = stringIdsOff + i * 4;
    if (offPos + 4 > bytes.length) break;
    const strOff = view.getUint32(offPos, true);
    if (strOff >= bytes.length) {
      strings.push("");
      continue;
    }
    strings.push(readMutf8(bytes, strOff));
  }

  const readString = (idx: number): string =>
    idx >= 0 && idx < strings.length ? strings[idx] : `#str_${idx}`;

  const types: string[] = [];
  const safeTypeCount = Math.min(typeIdsSize, 40000);
  for (let i = 0; i < safeTypeCount; i++) {
    const off = typeIdsOff + i * 4;
    if (off + 4 > bytes.length) break;
    types.push(readString(view.getUint32(off, true)));
  }

  const readType = (idx: number): string =>
    idx >= 0 && idx < types.length ? descriptorToName(types[idx]) : `type_${idx}`;

  const readProtoSignature = (protoIdx: number): { ret: string; params: string } => {
    const off = protoIdsOff + protoIdx * 12;
    if (off + 12 > bytes.length) return { ret: "?", params: "" };
    const retIdx = view.getUint32(off + 4, true);
    const paramsOff = view.getUint32(off + 8, true);
    let params = "";
    if (paramsOff > 0 && paramsOff + 4 <= bytes.length) {
      const pCount = Math.min(view.getUint32(paramsOff, true), 20);
      const list: string[] = [];
      for (let i = 0; i < pCount; i++) {
        const pPos = paramsOff + 4 + i * 2;
        if (pPos + 2 > bytes.length) break;
        list.push(readType(view.getUint16(pPos, true)).split(".").pop() ?? "?");
      }
      params = list.join(", ");
    }
    return { ret: readType(retIdx).split(".").pop() ?? "?", params };
  };

  const readField = (fieldIdx: number): DexFieldInfo | null => {
    const off = fieldIdsOff + fieldIdx * 8;
    if (off + 8 > bytes.length) return null;
    const typeIdx = view.getUint16(off + 2, true);
    const nameIdx = view.getUint32(off + 4, true);
    return { name: readString(nameIdx), type: readType(typeIdx).split(".").pop() ?? "?" };
  };

  const readMethod = (methodIdx: number, isDirect: boolean): DexMethodInfo | null => {
    const off = methodIdsOff + methodIdx * 8;
    if (off + 8 > bytes.length) return null;
    const classIdx = view.getUint16(off, true);
    const protoIdx = view.getUint16(off + 2, true);
    const nameIdx = view.getUint32(off + 4, true);
    const name = readString(nameIdx);
    const className = readType(classIdx);
    const proto = readProtoSignature(protoIdx);
    return {
      name,
      className,
      signature: `${proto.ret} ${name}(${proto.params})`,
      isDirect,
    };
  };

  const classes: DexClassInfo[] = [];
  const packageMap = new Map<string, { classCount: number; methodCount: number }>();
  const classesTruncated = classDefsSize > MAX_CLASSES_PARSED;
  const safeClassCount = Math.min(classDefsSize, MAX_CLASSES_PARSED);

  for (let i = 0; i < safeClassCount; i++) {
    const off = classDefsOff + i * 32;
    if (off + 32 > bytes.length) break;
    const classIdx = view.getUint32(off, true);
    const accessFlags = view.getUint32(off + 4, true);
    const superclassIdx = view.getUint32(off + 8, true);
    const sourceFileIdx = view.getUint32(off + 16, true);
    const classDataOff = view.getUint32(off + 24, true);

    const descriptor = classIdx < types.length ? types[classIdx] : "";
    const name = descriptorToName(descriptor);
    if (!name) continue;
    const pkg = packageOf(name);
    const superClass =
      superclassIdx !== 0xffffffff && superclassIdx < types.length
        ? descriptorToName(types[superclassIdx])
        : null;
    const sourceFile =
      sourceFileIdx !== 0xffffffff && sourceFileIdx < strings.length
        ? strings[sourceFileIdx]
        : null;

    const fields: DexFieldInfo[] = [];
    const methods: DexMethodInfo[] = [];
    let totalMethodsInClass = 0;

    if (classDataOff > 0 && classDataOff < bytes.length) {
      let cur = readUleb128(bytes, classDataOff);
      const staticFieldsSize = cur.value;
      cur = readUleb128(bytes, cur.next);
      const instanceFieldsSize = cur.value;
      cur = readUleb128(bytes, cur.next);
      const directMethodsSize = cur.value;
      cur = readUleb128(bytes, cur.next);
      const virtualMethodsSize = cur.value;
      totalMethodsInClass = directMethodsSize + virtualMethodsSize;

      let pos = cur.next;
      let fieldIdx = 0;
      for (let f = 0; f < Math.min(staticFieldsSize, 500); f++) {
        const diff = readUleb128(bytes, pos);
        const flags = readUleb128(bytes, diff.next);
        fieldIdx += diff.value;
        pos = flags.next;
        if (fields.length < MAX_FIELDS_PER_CLASS) {
          const info = readField(fieldIdx);
          if (info) fields.push(info);
        }
      }
      fieldIdx = 0;
      for (let f = 0; f < Math.min(instanceFieldsSize, 500); f++) {
        const diff = readUleb128(bytes, pos);
        const flags = readUleb128(bytes, diff.next);
        fieldIdx += diff.value;
        pos = flags.next;
        if (fields.length < MAX_FIELDS_PER_CLASS) {
          const info = readField(fieldIdx);
          if (info) fields.push(info);
        }
      }

      let methodIdx = 0;
      for (let m = 0; m < Math.min(directMethodsSize, 500); m++) {
        const diff = readUleb128(bytes, pos);
        const flags = readUleb128(bytes, diff.next);
        const codeOff = readUleb128(bytes, flags.next);
        methodIdx += diff.value;
        pos = codeOff.next;
        if (methods.length < MAX_METHODS_PER_CLASS) {
          const info = readMethod(methodIdx, true);
          if (info) methods.push(info);
        }
      }
      methodIdx = 0;
      for (let m = 0; m < Math.min(virtualMethodsSize, 500); m++) {
        const diff = readUleb128(bytes, pos);
        const flags = readUleb128(bytes, diff.next);
        const codeOff = readUleb128(bytes, flags.next);
        methodIdx += diff.value;
        pos = codeOff.next;
        if (methods.length < MAX_METHODS_PER_CLASS) {
          const info = readMethod(methodIdx, false);
          if (info) methods.push(info);
        }
      }
    }

    const pkgStat = packageMap.get(pkg) ?? { classCount: 0, methodCount: 0 };
    pkgStat.classCount += 1;
    pkgStat.methodCount += totalMethodsInClass;
    packageMap.set(pkg, pkgStat);

    classes.push({
      descriptor,
      name,
      packageName: pkg,
      superClass,
      sourceFile,
      accessFlags,
      methods,
      fields,
    });
  }

  const packages: DexPackageStat[] = [...packageMap.entries()]
    .map(([packageName, val]) => ({
      packageName,
      classCount: val.classCount,
      methodCount: val.methodCount,
    }))
    .sort((a, b) => b.classCount - a.classCount)
    .slice(0, 120);

  const urlSet = new Set<string>();
  const interestingSet = new Set<string>();
  for (const s of strings) {
    if (s.length < 4 || s.length > 220) continue;
    if (/^https?:\/\/[a-zA-Z0-9.-]+/i.test(s) || /^wss?:\/\/[a-zA-Z0-9.-]+/i.test(s)) {
      urlSet.add(s);
      continue;
    }
    if (
      interestingSet.size < 160 &&
      /(?:^\/api\/|token|auth|login|password|bearer|secret|prefs|sqlite|SELECT\s+|INSERT\s+|android\.intent\.|firebase|graphql|oauth|webview|encrypt|decrypt|shared_prefs)/i.test(
        s,
      )
    ) {
      interestingSet.add(s);
    }
  }

  if (stringIdsSize > MAX_STRINGS) {
    warnings.push(
      `String pool besar (${stringIdsSize.toLocaleString("id-ID")}); ${MAX_STRINGS.toLocaleString("id-ID")} string pertama dipindai.`,
    );
  }
  if (classesTruncated) {
    warnings.push(
      `Jumlah kelas besar (${classDefsSize.toLocaleString("id-ID")}); ${MAX_CLASSES_PARSED.toLocaleString("id-ID")} kelas pertama didekomposisi.`,
    );
  }

  return {
    fileName,
    version,
    fileSize: bytes.length,
    checksum,
    stringCount: stringIdsSize,
    typeCount: typeIdsSize,
    protoCount: protoIdsSize,
    fieldCount: fieldIdsSize,
    methodCount: methodIdsSize,
    classCount: classDefsSize,
    packages,
    classes,
    classesTruncated,
    urls: [...urlSet].slice(0, 100),
    interestingStrings: [...interestingSet].slice(0, 160),
    warnings,
  };
}

export function renderDexOutline(summary: DexSummary): string {
  const lines: string[] = [
    `# Ringkasan Dekompilasi DEX: ${summary.fileName}`,
    `# Versi DEX: ${summary.version} | Checksum: ${summary.checksum}`,
    `# Statistik: ${summary.classCount} kelas, ${summary.methodCount} metode, ${summary.fieldCount} field, ${summary.stringCount} string`,
    "",
  ];

  const byPkg = new Map<string, DexClassInfo[]>();
  for (const cls of summary.classes.slice(0, 400)) {
    const arr = byPkg.get(cls.packageName) ?? [];
    arr.push(cls);
    byPkg.set(cls.packageName, arr);
  }

  for (const [pkg, clsList] of [...byPkg.entries()].slice(0, 60)) {
    lines.push(`// === Package: ${pkg} (${clsList.length} kelas) ===`);
    for (const cls of clsList.slice(0, 40)) {
      const shortName = cls.name.split(".").pop() ?? cls.name;
      const ext = cls.superClass ? ` extends ${cls.superClass}` : "";
      const src = cls.sourceFile ? `  // source: ${cls.sourceFile}` : "";
      lines.push(`class ${shortName}${ext} {${src}`);
      for (const f of cls.fields.slice(0, 20)) {
        lines.push(`  field ${f.type} ${f.name};`);
      }
      for (const m of cls.methods.slice(0, 30)) {
        lines.push(`  ${m.isDirect ? "direct" : "virtual"} ${m.signature};`);
      }
      lines.push("}");
      lines.push("");
    }
  }

  if (summary.urls.length > 0) {
    lines.push("// === URL & Endpoint yang Ditemukan ===");
    for (const u of summary.urls.slice(0, 60)) {
      lines.push(`//   ${u}`);
    }
  }

  return lines.join("\n");
}
