import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type {
  NativeElfSection,
  NativeElfSymbol,
  NativeToolInspection,
} from "../shared/types.js";

const execFileAsync = promisify(execFile);

const MAX_ELF_BYTES = 8 * 1024 * 1024;
const TOOL_TIMEOUT_MS = 6000;
const TOOL_MAX_BUFFER = 2 * 1024 * 1024;

export function isElfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  );
}

async function runTool(cmd: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const res = await execFileAsync(cmd, args, {
      timeout: TOOL_TIMEOUT_MS,
      maxBuffer: TOOL_MAX_BUFFER,
      encoding: "utf8",
    });
    return { ok: true, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: typeof e.stdout === "string" ? e.stdout : "",
      stderr: typeof e.stderr === "string" ? e.stderr : e.message ?? "",
    };
  }
}

function parseDynamicSection(output: string): { neededLibraries: string[]; soname: string | null } {
  const needed = new Set<string>();
  let soname: string | null = null;
  for (const line of output.split("\n")) {
    const n = line.match(/\(NEEDED\)\s+Shared library:\s*\[([^\]]+)\]/);
    if (n) {
      needed.add(n[1]);
      continue;
    }
    const s = line.match(/\(SONAME\)\s+Library soname:\s*\[([^\]]+)\]/);
    if (s && !soname) {
      soname = s[1];
    }
  }
  return { neededLibraries: [...needed].slice(0, 80), soname };
}

function parseSections(output: string): NativeElfSection[] {
  const sections: NativeElfSection[] = [];
  for (const line of output.split("\n")) {
    const m = line.match(
      /^\s*\[\s*\d+\]\s+(\S+)\s+(\S+)\s+[0-9a-fA-F]+\s+[0-9a-fA-F]+\s+([0-9a-fA-F]+)\s+[0-9a-fA-F]+\s*(\S*)/,
    );
    if (!m) continue;
    const name = m[1];
    if (name === "NULL") continue;
    sections.push({
      name,
      type: m[2],
      size: `0x${m[3]}`,
      flags: m[4] || "-",
    });
    if (sections.length >= 60) break;
  }
  return sections;
}

function parseDynamicSymbols(output: string): { symbols: NativeElfSymbol[]; jniSymbols: string[] } {
  const symbols: NativeElfSymbol[] = [];
  const jni = new Set<string>();
  for (const line of output.split("\n")) {
    const m = line.match(
      /^\s*\d+:\s+[0-9a-fA-F]+\s+(\d+|0x[0-9a-fA-F]+)\s+(\S+)\s+(\S+)\s+\S+\s+(\S+)\s+(\S+)/,
    );
    if (!m) continue;
    const ndx = m[4];
    const name = m[5];
    if (ndx === "UND" || !name) continue;
    const isJni = name.startsWith("Java_") || name === "JNI_OnLoad" || name === "JNI_OnUnload";
    if (isJni) jni.add(name);
    if (symbols.length < 160) {
      symbols.push({
        name,
        type: m[2],
        bind: m[3],
        size: m[1],
        isJni,
      });
    }
  }
  symbols.sort((a, b) => Number(b.isJni) - Number(a.isJni));
  return { symbols, jniSymbols: [...jni].slice(0, 120) };
}

function extractInterestingStrings(output: string): string[] {
  const all = output
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 && s.length <= 220);

  const prioritized: string[] = [];
  const rest: string[] = [];
  const seen = new Set<string>();

  for (const s of all) {
    if (seen.has(s)) continue;
    seen.add(s);
    if (
      /(?:https?:\/\/|wss?:\/\/|\/api\/|java\/|okhttp|retrofit|ssl|crypto|key|token|jni|lib[a-z0-9_]+\.so)/i.test(
        s,
      )
    ) {
      prioritized.push(s);
    } else {
      rest.push(s);
    }
  }

  return [...prioritized.slice(0, 80), ...rest.slice(0, 60)].slice(0, 120);
}

export async function inspectElfWithSystemTools(
  bytes: Uint8Array,
): Promise<NativeToolInspection | undefined> {
  if (!isElfBytes(bytes) || bytes.length === 0 || bytes.length > MAX_ELF_BYTES) {
    return undefined;
  }

  const dir = await mkdtemp(join(tmpdir(), "rea-elf-"));
  const filePath = join(dir, "target.elf");

  try {
    await writeFile(filePath, bytes);

    const [dynRes, secRes, symRes, strRes, disRes] = await Promise.all([
      runTool("readelf", ["-d", "-W", filePath]),
      runTool("readelf", ["-S", "-W", filePath]),
      runTool("readelf", ["--dyn-syms", "-W", filePath]),
      runTool("strings", ["-n", "6", filePath]),
      runTool("objdump", ["-d", "-M", "intel", filePath]),
    ]);

    const warnings: string[] = [];
    const { neededLibraries, soname } = parseDynamicSection(dynRes.stdout);
    const sections = parseSections(secRes.stdout);
    const { symbols, jniSymbols } = parseDynamicSymbols(symRes.stdout);
    const strings = extractInterestingStrings(strRes.stdout);

    let disassemblyPreview = "";
    let disassemblyNote = "";

    if (disRes.ok && disRes.stdout.trim().length > 0) {
      const lines = disRes.stdout.split("\n").slice(0, 140);
      disassemblyPreview = lines.join("\n");
      disassemblyNote = "Menampilkan hingga 140 baris awal disassembly (GNU objdump, sintaks Intel).";
    } else {
      disassemblyNote =
        "Disassembly objdump tidak tersedia untuk arsitektur ELF ini di host x86_64 (mis. ARM64/ARM/MIPS). Header, dependensi, section, simbol JNI, dan string tetap dibaca penuh lewat readelf & strings.";
      if (disRes.stderr && !disRes.stderr.includes("can't disassemble")) {
        warnings.push("objdump melewati disassembly pada file biner ini.");
      }
    }

    if (!dynRes.ok) warnings.push("readelf gagal membaca bagian dynamic (DT_NEEDED).");
    if (!symRes.ok) warnings.push("readelf gagal membaca tabel simbol dinamis.");

    return {
      toolSummary: "GNU readelf, objdump & strings (backend)",
      neededLibraries,
      soname,
      sections,
      symbols,
      jniSymbols,
      strings,
      disassemblyPreview,
      disassemblyNote,
      warnings,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
