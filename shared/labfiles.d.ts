// Types for shared/labfiles.js, so Pixel Art (TypeScript) can use it. See that file for what each part does.
export interface LabFileEntry { name: string; size: number; mtime: number; }
export interface LabFilesBridge {
  info(): Promise<{ lab: string; drive: string; labExists: boolean; driveExists: boolean }>;
  list(root: 'lab' | 'drive', rel: string): Promise<LabFileEntry[]>;
  read(root: 'lab' | 'drive', rel: string): Promise<Uint8Array>;
  write(root: 'lab', rel: string, bytes: Uint8Array): Promise<{ mtime: number; size: number }>;
  trash(root: 'lab', rel: string): Promise<boolean>;
  move(root: 'lab', from: string, to: string): Promise<boolean>;
  openFolder(sub?: string): Promise<void>;
}
export const available: boolean;
export function info(): Promise<{ lab: string; drive: string; labExists: boolean; driveExists: boolean } | null>;
export function openFolder(sub?: string): Promise<void>;
export const TOOL_FOLDERS: string[];
export function trashEverything(): Promise<number>;
export function raw(): LabFilesBridge | null;
export function safeName(name: string, fallback?: string): string;
export function uniqueName(base: string, ext: string, taken: Set<string>): string;

export interface MirrorOptions<R> {
  tool: string;
  ext: string;
  encode(rec: R): Uint8Array | Promise<Uint8Array>;
  decode(bytes: Uint8Array, fileName: string, link: { id: string | null; mtime: number }): R | null | Promise<R | null>;
  idOf?(rec: R): string;
  nameOf?(rec: R): string;
  modifiedOf?(rec: R): number;
  delay?: number;
}
export interface SyncResult { imported: number; written: number; failed?: number; }
export interface Mirror<R> {
  available: boolean;
  saved(rec: R): void;
  deleted(id: string): void;
  trashAll(): Promise<number>;
  flush(): Promise<void>;
  reconcile(io: { list(): Promise<{ id: string; modified?: number }[]>; load(id: string): Promise<R | null | undefined>; store(rec: R): Promise<void> }): Promise<SyncResult>;
}
export function mirror<R>(opts: MirrorOptions<R>): Mirror<R>;
