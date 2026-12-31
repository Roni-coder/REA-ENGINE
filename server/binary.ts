import type { BinaryHeaderSummary, DetectedFormat } from "../shared/types.js";

export function toHexPreview(bytes: Uint8Array, limit = 512): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, limit));
  const lines: string[] = [];
  for (let i = 0; i < slice.length; i += 16) {
    const chunk = slice.subarray(i, Math.min(i + 16, slice.length));
    const offset = i.toString(16).padStart(8, "0");
    const hex = Array.from(chunk)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(" ")
      .padEnd(47, " ");
    const ascii = Array.from(chunk)
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : "."))
      .join("");
    lines.push(`${offset}  ${hex}  |${ascii}|`);
  }
  return lines.join("\n");
}

export function extractPrintableStrings(bytes: Uint8Array, maxCount = 80, maxScan = 256 * 1024): string[] {
  const limit = Math.min(bytes.length, maxScan);
  const results = new Set<string>();
  let current = "";
  for (let i = 0; i < limit; i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      current += String.fromCharCode(b);
      if (current.length > 200) {
        current = "";
      }
    } else {
      if (current.length >= 6) {
        results.add(current.trim());
        if (results.size >= maxCount) break;
      }
      current = "";
    }
  }
  if (current.length >= 6 && results.size < maxCount) {
    results.add(current.trim());
  }
  return [...results];
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
}

export function detectFormat(fileName: string, bytes: Uint8Array): DetectedFormat {
  const ext = extensionOf(fileName);
  const magicHex = Array.from(bytes.subarray(0, Math.min(bytes.length, 8)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join(" ");

  const isZipMagic =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);

  if (isZipMagic) {
    if (ext === "apk") {
      return {
        kind: "apk",
        label: "Android APK",
        mimeHint: "application/vnd.android.package-archive",
        isArchive: true,
        isAndroidPackage: true,
        magicHex,
      };
    }
    if (ext === "aab") {
      return {
        kind: "aab",
        label: "Android App Bundle",
        isArchive: true,
        isAndroidPackage: true,
        magicHex,
      };
    }
    if (ext === "aar") {
      return {
        kind: "aar",
        label: "Android Library (AAR)",
        isArchive: true,
        isAndroidPackage: true,
        magicHex,
      };
    }
    if (ext === "jar" || ext === "war") {
      return {
        kind: "jar",
        label: `Java Archive (${ext.toUpperCase()})`,
        isArchive: true,
        isAndroidPackage: false,
        magicHex,
      };
    }
    if (ext === "ipa") {
      return {
        kind: "ipa",
        label: "iOS IPA Package",
        isArchive: true,
        isAndroidPackage: false,
        magicHex,
      };
    }
    return {
      kind: "zip",
      label: "Arsip ZIP",
      mimeHint: "application/zip",
      isArchive: true,
      isAndroidPackage: false,
      magicHex,
    };
  }

  if (bytes.length >= 4 && bytes[0] === 0x64 && bytes[1] === 0x65 && bytes[2] === 0x78 && bytes[3] === 0x0a) {
    return { kind: "dex", label: "Dalvik DEX", isArchive: false, isAndroidPackage: false, magicHex };
  }
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    return { kind: "elf", label: "ELF Native Binary", isArchive: false, isAndroidPackage: false, magicHex };
  }
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return { kind: "pe", label: "Windows PE Executable / DLL", isArchive: false, isAndroidPackage: false, magicHex };
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x73 &&
    bytes[3] === 0x6d
  ) {
    return { kind: "wasm", label: "WebAssembly Module", isArchive: false, isAndroidPackage: false, magicHex };
  }
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
      (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe))
  ) {
    return { kind: "macho", label: "Mach-O / Java Class", isArchive: false, isAndroidPackage: false, magicHex };
  }
  if (bytes.length >= 16 && new TextDecoder("ascii").decode(bytes.subarray(0, 15)) === "SQLite format 3") {
    return { kind: "sqlite", label: "SQLite Database", isArchive: false, isAndroidPackage: false, magicHex };
  }
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return { kind: "pdf", label: "Dokumen PDF", isArchive: false, isAndroidPackage: false, magicHex };
  }
  if (bytes.length >= 2 && bytes[0] === 0x03 && bytes[1] === 0x00) {
    return { kind: "axml", label: "Android Binary XML", isArchive: false, isAndroidPackage: false, magicHex };
  }

  return {
    kind: ext || "file",
    label: ext ? `File .${ext.toUpperCase()}` : "File Biner / Teks",
    isArchive: false,
    isAndroidPackage: false,
    magicHex,
  };
}

export function inspectBinaryHeader(fileName: string, bytes: Uint8Array): BinaryHeaderSummary {
  const format = detectFormat(fileName, bytes);
  const details: Record<string, string> = {
    Ukuran: `${bytes.length.toLocaleString("id-ID")} byte`,
    Magic: format.magicHex || "-",
  };
  let architecture: string | undefined;
  let bits: string | undefined;
  let endianness: string | undefined;
  let entryPoint: string | undefined;

  if (format.kind === "elf" && bytes.length >= 52) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const eiClass = bytes[4];
    const eiData = bytes[5];
    const le = eiData === 1;
    bits = eiClass === 2 ? "64-bit" : eiClass === 1 ? "32-bit" : "unknown";
    endianness = le ? "Little-endian" : "Big-endian";
    const machine = view.getUint16(18, le);
    const machines: Record<number, string> = {
      3: "x86 (i386)",
      8: "MIPS",
      40: "ARM (32-bit)",
      62: "x86_64",
      183: "ARM64 (AArch64)",
      243: "RISC-V",
    };
    architecture = machines[machine] ?? `ELF machine ${machine}`;
    const eType = view.getUint16(16, le);
    details["Tipe ELF"] =
      eType === 2 ? "Executable" : eType === 3 ? "Shared Object (.so)" : eType === 1 ? "Relocatable" : String(eType);
    if (eiClass === 2 && bytes.length >= 32) {
      entryPoint = `0x${view.getBigUint64(24, le).toString(16)}`;
    } else if (eiClass === 1 && bytes.length >= 28) {
      entryPoint = `0x${view.getUint32(24, le).toString(16)}`;
    }
  } else if (format.kind === "pe" && bytes.length >= 0x40) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const peOff = view.getUint32(0x3c, true);
    if (peOff + 24 <= bytes.length && view.getUint32(peOff, true) === 0x00004550) {
      const machine = view.getUint16(peOff + 4, true);
      const peMachines: Record<number, string> = {
        0x014c: "x86",
        0x8664: "x86_64",
        0x01c0: "ARM",
        0xaa64: "ARM64",
      };
      architecture = peMachines[machine] ?? `PE 0x${machine.toString(16)}`;
      details["Jumlah Section"] = String(view.getUint16(peOff + 6, true));
      bits = machine === 0x8664 || machine === 0xaa64 ? "64-bit" : "32-bit";
    }
  } else if (format.kind === "wasm" && bytes.length >= 8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    details["Versi WASM"] = String(view.getUint32(4, true));
  } else if (format.kind === "sqlite" && bytes.length >= 32) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pageSize = view.getUint16(16, false);
    details["Ukuran Halaman"] = `${pageSize === 1 ? 65536 : pageSize} byte`;
    details["Perkiraan Halaman"] = String(view.getUint32(28, false));
  }

  return {
    format: format.label,
    architecture,
    bits,
    endianness,
    entryPoint,
    details,
    hexPreview: toHexPreview(bytes, 512),
    extractedStrings: extractPrintableStrings(bytes, 80),
  };
}
