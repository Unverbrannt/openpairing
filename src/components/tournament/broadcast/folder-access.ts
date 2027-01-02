// The browser's side of a local folder: choosing it, reading its PGN files,
// and remembering it for the next visit (docs/plans/broadcast-local-folder-and-pgn-export.md).
// Everything here reads. The folder is opened with mode "read", so the browser
// itself refuses a write.

import { isPgnFile, type FolderFile } from "@/lib/broadcast/folder-scan";

type Permission = "granted" | "denied" | "prompt";

interface FileEntry {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}

/** `FileSystemDirectoryHandle`, as far as it is used (TypeScript's DOM types leave the permission calls out). */
export interface FolderHandle {
  kind: "directory";
  name: string;
  values(): AsyncIterable<FileEntry | { kind: "directory"; name: string }>;
  queryPermission?(options: { mode: "read" }): Promise<Permission>;
  requestPermission?(options: { mode: "read" }): Promise<Permission>;
}

type PickerWindow = Window & { showDirectoryPicker?: (options: { mode: "read"; id: string }) => Promise<FolderHandle> };

/** Chrome, Edge and Opera on a computer, over https or on localhost. */
export const canReadFolders = (): boolean => typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";

/** Null: the arbiter closed the dialog. Only works on a click. */
export async function pickFolder(): Promise<FolderHandle | null> {
  try {
    return await (window as PickerWindow).showDirectoryPicker!({ mode: "read", id: "openpairing-broadcast" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return null;
    throw err;
  }
}

export async function mayRead(folder: FolderHandle): Promise<boolean> {
  return folder.queryPermission === undefined || (await folder.queryPermission({ mode: "read" })) === "granted";
}

/** Asks again after a reload; only works on a click. */
export async function askToRead(folder: FolderHandle): Promise<boolean> {
  return folder.requestPermission === undefined || (await folder.requestPermission({ mode: "read" })) === "granted";
}

const asFolderFile = (file: File): FolderFile => ({
  name: file.name,
  size: file.size,
  lastModified: file.lastModified,
  read: async () => new Uint8Array(await file.arrayBuffer()),
});

/** The PGN files directly in the folder; no subfolders, no other files. */
export async function listFolder(folder: FolderHandle): Promise<FolderFile[]> {
  const files: FolderFile[] = [];
  for await (const entry of folder.values()) {
    if (entry.kind !== "file" || !isPgnFile(entry.name)) continue;
    try {
      files.push(asFolderFile(await (entry as FileEntry).getFile()));
    } catch (err) {
      // Held open by the software just now: an unreadable file, tried again.
      files.push({ name: entry.name, size: -1, lastModified: -1, read: () => Promise.reject(err) });
    }
  }
  return files;
}

export const filesOfInput = (list: ArrayLike<File>): FolderFile[] => Array.from(list).filter((f) => isPgnFile(f.name)).map(asFolderFile);

// --- What the browser remembers of a source ----------------------------------

export interface FolderRecord {
  sourceId: string;
  /** Null where the browser cannot keep a folder: the files are chosen by hand. */
  folder: FolderHandle | null;
  /** Game key → fingerprint of what the server has. */
  sent: Record<string, string>;
}

const STORE = "folders";

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("openpairing-broadcast", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "sourceId" });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await database();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = work(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // A private window without storage: the broadcast runs, only the folder is not remembered.
    return undefined;
  }
}

export const loadRecord = (sourceId: string) => run<FolderRecord | undefined>("readonly", (s) => s.get(sourceId));
export const saveRecord = (record: FolderRecord) => run("readwrite", (s) => s.put(record));
export const deleteRecord = (sourceId: string) => run("readwrite", (s) => s.delete(sourceId));
