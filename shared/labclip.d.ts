// Types for shared/labclip.js (the Dev Lab clipboard), for Pixel Art's TypeScript.
export interface ClipMeta { w: number; h: number; from: string; name: string; pixel: boolean; time: number; system?: boolean; }
export interface ClipPicture extends ClipMeta { canvas: HTMLCanvasElement; }
export function onChange(fn: (meta: ClipMeta) => void): () => void;
export function canvasFromRGBA(data: Uint8ClampedArray | Uint8Array | Uint32Array, w: number, h: number): HTMLCanvasElement;
export function rgbaOf(canvas: HTMLCanvasElement): ImageData;
export function copyPicture(src: HTMLCanvasElement | ImageData, info?: { from?: string; name?: string; pixel?: boolean }): Promise<{ ok: true; meta: ClipMeta } | { ok: false; reason: string }>;
export function peek(): Promise<ClipMeta | null>;
export function readPicture(): Promise<ClipPicture | null>;
export function clear(): Promise<void>;
export function pictureFromPasteEvent(e: ClipboardEvent): Promise<ClipPicture | null>;
export function pictureToPaste(e?: ClipboardEvent | null): Promise<ClipPicture | null>;
export function describe(m: ClipMeta | null): string;
export function scaleCrisp(canvas: HTMLCanvasElement, factor: number): HTMLCanvasElement;
export function crispFactor(w: number, h: number, targetW: number, targetH: number): number;
