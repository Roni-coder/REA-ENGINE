import { useRef, useState, type DragEvent } from "react";
import { FolderOpen, Loader2, Trash2, Upload, ArrowRight, FileArchive } from "lucide-react";
import type { SessionListItem } from "../api/client";

interface UploadScreenProps {
  isUploading: boolean;
  error: string | null;
  recentSessions: SessionListItem[];
  onUpload: (
    files: File[],
    relativePaths: string[],
    uploadMode: "archive" | "folder" | "files" | "single",
  ) => void;
  onOpenSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
}

interface EntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (file: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: EntryLike[]) => void, err?: (e: unknown) => void) => void;
  };
}

async function readAllDroppedEntries(
  items: DataTransferItemList,
): Promise<{ files: File[]; relativePaths: string[]; isFolder: boolean }> {
  const files: File[] = [];
  const relativePaths: string[] = [];
  let isFolder = false;

  const walk = async (entry: EntryLike, prefix: string): Promise<void> => {
    if (files.length >= 900) return;
    if (entry.isFile && entry.file) {
      const f = await new Promise<File>((resolve, reject) => {
        entry.file!(resolve, reject);
      });
      files.push(f);
      relativePaths.push(prefix ? `${prefix}/${entry.name}` : entry.name);
    } else if (entry.isDirectory && entry.createReader) {
      isFolder = true;
      const reader = entry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      while (true) {
        const batch = await new Promise<EntryLike[]>((resolve, reject) => {
          reader.readEntries(resolve, reject);
        });
        if (!batch.length) break;
        for (const child of batch) {
          await walk(child, nextPrefix);
          if (files.length >= 900) break;
        }
      }
    }
  };

  const entries: EntryLike[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i] as DataTransferItem & {
      webkitGetAsEntry?: () => EntryLike | null;
    };
    const entry = item.webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }

  for (const entry of entries) {
    await walk(entry, "");
  }
  return { files, relativePaths, isFolder };
}

export function UploadScreen({
  isUploading,
  error,
  recentSessions,
  onUpload,
  onOpenSession,
  onDeleteSession,
}: UploadScreenProps) {
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleFilesSelected = (list: FileList | null, fromFolder: boolean) => {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    const relativePaths = files.map((f) => {
      const withRel = f as File & { webkitRelativePath?: string };
      return withRel.webkitRelativePath || f.name;
    });
    const mode = fromFolder ? "folder" : files.length === 1 ? "single" : "files";
    onUpload(files, relativePaths, mode);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (isUploading) return;

    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      const { files, relativePaths, isFolder } = await readAllDroppedEntries(e.dataTransfer.items);
      if (files.length > 0) {
        onUpload(files, relativePaths, isFolder ? "folder" : files.length === 1 ? "single" : "files");
        return;
      }
    }
    handleFilesSelected(e.dataTransfer.files, false);
  };

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-12">
      <div className="mb-10 max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900 text-balance sm:text-4xl">
          Bedah struktur APK, arsip ZIP, atau folder kode menjadi alur kerja yang jelas
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate-600">
          Unggah file atau folder proyek Anda untuk dianalisis langsung di backend: membongkar isi
          arsip, mendekode AndroidManifest.xml dan struktur DEX, menyusun peta alur kerja, lalu
          menemukan bagian kode yang perlu diubah dengan bantuan AI.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isUploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed px-8 py-14 text-center transition-colors ${
          dragging
            ? "border-blue-600 bg-blue-50/60"
            : "border-slate-300 bg-white hover:border-slate-400"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFilesSelected(e.target.files, false);
            e.target.value = "";
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          className="hidden"
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(e) => {
            handleFilesSelected(e.target.files, true);
            e.target.value = "";
          }}
        />

        {isUploading ? (
          <div className="flex flex-col items-center justify-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-blue-700" />
            <p className="text-base font-medium text-slate-900">
              Menganalisis dan mengekstrak struktur artefak...
            </p>
            <p className="text-sm text-slate-500">
              Backend sedang membaca isi arsip, header biner, manifest, dan simbol kode.
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <FileArchive className="h-6 w-6" />
            </div>
            <p className="text-lg font-medium text-slate-900">
              Tarik dan lepas APK, ZIP, folder, atau file apa pun ke sini
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Mendukung APK, AAB, JAR, ZIP, DEX, SO/ELF, EXE, WASM, SQLite, atau folder source code · Maks. 100 MB
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" />
                Pilih File / APK / ZIP
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-4 w-4" />
                Unggah Folder Proyek
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="mt-10 grid gap-6 border-t border-slate-200 pt-8 sm:grid-cols-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">01. Ekstraksi & Dekode</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Membongkar arsip langsung di memori, mendekode AndroidManifest.xml biner, serta
            memindai kelas, field, metode, dan URL dari file DEX maupun source code.
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">02. Peta Alur Kerja</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Menyusun titik masuk, layar UI, komponen latar belakang, logika inti, dan jaringan ke
            dalam diagram alur yang saling terhubung dengan bukti file nyata.
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">03. Pencari Kode AI</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Tanyakan fitur atau perubahan yang Anda inginkan dalam bahasa alami untuk menemukan
            path file, nomor baris, dampak alur kerja, dan langkah modifikasinya.
          </p>
        </div>
      </div>

      {recentSessions.length > 0 && (
        <section className="mt-10 border-t border-slate-200 pt-8">
          <h2 className="text-sm font-semibold text-slate-900">Sesi Aktif Sebelumnya</h2>
          <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {recentSessions.map((item) => (
              <div
                key={item.sessionId}
                className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-slate-50"
              >
                <button
                  type="button"
                  onClick={() => onOpenSession(item.sessionId)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-4 text-left"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {item.label} · {item.totalFiles.toLocaleString("id-ID")} file
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
                <button
                  type="button"
                  aria-label={`Hapus sesi ${item.name}`}
                  onClick={() => onDeleteSession(item.sessionId)}
                  className="cursor-pointer rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
