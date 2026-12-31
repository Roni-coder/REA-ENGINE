import type { EvidenceBasis, FileCategory } from "../../shared/types";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function categoryLabel(category: FileCategory): string {
  switch (category) {
    case "manifest":
      return "Manifest";
    case "code":
      return "Kode";
    case "dex":
      return "DEX";
    case "config":
      return "Config";
    case "resource":
      return "Resource";
    case "native":
      return "Native";
    case "asset":
      return "Aset";
    case "archive":
      return "Arsip";
    default:
      return "Lainnya";
  }
}

export function basisLabel(basis: EvidenceBasis): string {
  switch (basis) {
    case "observation":
      return "Observasi";
    case "derivation":
      return "Turunan";
    case "inference":
      return "Inferensi";
  }
}

export function workflowCategoryLabel(
  category:
    | "entry"
    | "ui"
    | "logic"
    | "network"
    | "storage"
    | "config"
    | "native"
    | "permission",
): string {
  switch (category) {
    case "entry":
      return "Titik Masuk";
    case "ui":
      return "Antarmuka";
    case "logic":
      return "Logika Inti";
    case "network":
      return "Jaringan";
    case "storage":
      return "Penyimpanan";
    case "config":
      return "Konfigurasi";
    case "native":
      return "Native";
    case "permission":
      return "Izin Sistem";
  }
}
