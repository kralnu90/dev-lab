import { createHash } from 'node:crypto';
import { FOLDER_MIME } from '../src/app/sync/drive';

// ------------------------------------------------------------ fake Google Drive
interface FFile { id: string; name: string; parents: string[]; mimeType: string; data: Uint8Array; trashed: boolean; version: number; }

export class FakeDrive {
  files = new Map<string, FFile>();
  online = true;
  downloads = 0;
  private n = 0;
  md5 = (b: Uint8Array) => createHash('md5').update(b).digest('hex');
  meta(f: FFile) { return { id: f.id, name: f.name, md5Checksum: f.mimeType === FOLDER_MIME ? undefined : this.md5(f.data), version: String(f.version), mimeType: f.mimeType, size: String(f.data.length) }; }
  add(name: string, parent: string, data: Uint8Array, mimeType = 'application/octet-stream') {
    const f: FFile = { id: `f${++this.n}`, name, parents: [parent], mimeType, data, trashed: false, version: 1 };
    this.files.set(f.id, f);
    return f;
  }
  /** What rclone/Aseprite on the laptop does when saving over a file: same id, new bytes. */
  laptopSave(id: string, data: Uint8Array) { const f = this.files.get(id)!; f.data = data; f.version++; }
  inFolder(folderId: string) { return [...this.files.values()].filter((f) => !f.trashed && f.parents.includes(folderId) && f.mimeType !== FOLDER_MIME); }

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    if (!this.online) throw new TypeError('Failed to fetch');
    const u = new URL(url);
    const method = init.method ?? 'GET';
    const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
    let m: RegExpMatchArray | null;
    if (method === 'GET' && u.pathname === '/drive/v3/files') {
      const q = u.searchParams.get('q')!;
      const parent = /'([^']+)' in parents/.exec(q)![1];
      const name = /name='([^']+)'/.exec(q)?.[1];
      const wantFolders = q.includes(`mimeType='${FOLDER_MIME}'`);
      const list = [...this.files.values()].filter((f) => !f.trashed && f.parents.includes(parent)
        && (wantFolders ? f.mimeType === FOLDER_MIME : f.mimeType !== FOLDER_MIME) && (!name || f.name === name));
      return json({ files: list.map((f) => this.meta(f)) });
    }
    if (method === 'POST' && u.pathname === '/drive/v3/files') {
      const b = JSON.parse(init.body as string);
      return json(this.meta(this.add(b.name, b.parents[0], new Uint8Array(), b.mimeType)));
    }
    if (method === 'POST' && u.pathname === '/upload/drive/v3/files') {
      const raw = new Uint8Array(await (init.body as Blob).arrayBuffer());
      const text = new TextDecoder('latin1').decode(raw);
      const boundary = /boundary=(\S+)/.exec((init.headers as Record<string, string>)['Content-Type'])![1];
      const metaJson = JSON.parse(text.split('\r\n\r\n')[1].split(`\r\n--${boundary}`)[0]);
      const second = text.indexOf(`--${boundary}`, text.indexOf(`--${boundary}`) + 1);
      const start = text.indexOf('\r\n\r\n', second) + 4;
      const end = text.lastIndexOf(`\r\n--${boundary}--`);
      return json(this.meta(this.add(metaJson.name, metaJson.parents[0], raw.slice(start, end))));
    }
    if (method === 'PATCH' && (m = u.pathname.match(/^\/upload\/drive\/v3\/files\/(\w+)$/))) {
      const f = this.files.get(m[1])!;
      f.data = new Uint8Array(await (init.body as Blob).arrayBuffer());
      f.version++;
      return json(this.meta(f));
    }
    if (method === 'GET' && (m = u.pathname.match(/^\/drive\/v3\/files\/(\w+)$/)) && u.searchParams.get('alt') === 'media') {
      const f = this.files.get(m[1]);
      if (!f || f.trashed) return json({ error: { message: 'nf' } }, 404);
      this.downloads++;
      return new Response(f.data as BodyInit, { status: 200 });
    }
    if (method === 'PATCH' && (m = u.pathname.match(/^\/drive\/v3\/files\/(\w+)$/))) {
      const f = this.files.get(m[1])!;
      const b = JSON.parse(init.body as string);
      if (b.trashed) f.trashed = true;
      if (b.name) f.name = b.name;
      return json(this.meta(f));
    }
    return json({ error: { message: `unhandled ${method} ${u.pathname}` } }, 400);
  };
}
