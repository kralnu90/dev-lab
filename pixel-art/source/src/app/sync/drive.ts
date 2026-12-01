// Minimal Google Drive v3 client (REST + fetch). With the drive.file scope it
// only ever sees files this app (or rclone using the same Google Cloud
// project) created, or files the user explicitly opened with it.

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FIELDS = 'id,name,md5Checksum,modifiedTime,version,size,mimeType';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFile {
  id: string;
  name: string;
  md5Checksum?: string;
  modifiedTime?: string;
  version?: string;
  size?: string;
  mimeType?: string;
}

export class DriveError extends Error {
  constructor(message: string, public status = 0, public offline = false) { super(message); }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export class DriveClient {
  /** Count of bytes downloaded/uploaded (for keeping hotspot use small). */
  bytesDown = 0;
  bytesUp = 0;

  constructor(private fetchFn: Fetch, private getToken: (forceRefresh?: boolean) => Promise<string>) {}

  private async req(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const token = await this.getToken(!retry);
    let res: Response;
    try {
      res = await this.fetchFn(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });
    } catch {
      throw new DriveError('Could not reach Google Drive.', 0, true);
    }
    if (res.status === 401 && retry) return this.req(url, init, false);
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json())?.error?.message ?? ''; } catch { /* not JSON */ }
      if (res.status === 401) throw new DriveError('Google sign-in has expired. Connect Google Drive again in Settings.', 401);
      if (res.status === 403) throw new DriveError(`Google Drive refused the request. ${msg}`.trim(), 403);
      if (res.status === 404) throw new DriveError('File not found on Google Drive.', 404);
      throw new DriveError(`Google Drive error ${res.status}${msg ? `: ${msg}` : ''}`, res.status);
    }
    return res;
  }

  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    return (await this.req(url, init)).json() as Promise<T>;
  }

  async findFolder(name: string, parent: string): Promise<string | null> {
    const query = `name='${q(name)}' and mimeType='${FOLDER_MIME}' and '${q(parent)}' in parents and trashed=false`;
    const r = await this.json<{ files: DriveFile[] }>(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id,name)&spaces=drive&pageSize=10`);
    return r.files[0]?.id ?? null;
  }

  async createFolder(name: string, parent: string): Promise<string> {
    const r = await this.json<DriveFile>(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }),
    });
    return r.id;
  }

  async ensureFolder(name: string, parent: string): Promise<string> {
    return (await this.findFolder(name, parent)) ?? this.createFolder(name, parent);
  }

  /** Files (not folders) directly inside a folder, metadata only. */
  async list(folderId: string): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let page = '';
    do {
      const query = `'${q(folderId)}' in parents and trashed=false and mimeType!='${FOLDER_MIME}'`;
      const r = await this.json<{ files: DriveFile[]; nextPageToken?: string }>(
        `${API}/files?q=${encodeURIComponent(query)}&fields=nextPageToken,files(${FIELDS})&spaces=drive&pageSize=200${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
      out.push(...r.files);
      page = r.nextPageToken ?? '';
    } while (page);
    return out;
  }

  async download(id: string): Promise<Uint8Array> {
    const res = await this.req(`${API}/files/${encodeURIComponent(id)}?alt=media`);
    const b = new Uint8Array(await res.arrayBuffer());
    this.bytesDown += b.length;
    return b;
  }

  async create(name: string, folderId: string, data: Uint8Array, mime = 'application/octet-stream'): Promise<DriveFile> {
    const boundary = 'kpl' + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name, parents: [folderId] });
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
      data as BlobPart,
      `\r\n--${boundary}--`,
    ]);
    const r = await this.json<DriveFile>(`${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`, {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
    });
    this.bytesUp += data.length;
    return r;
  }

  async update(id: string, data: Uint8Array, mime = 'application/octet-stream'): Promise<DriveFile> {
    const r = await this.json<DriveFile>(`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=${FIELDS}`, {
      method: 'PATCH', headers: { 'Content-Type': mime }, body: new Blob([data as BlobPart]),
    });
    this.bytesUp += data.length;
    return r;
  }

  async rename(id: string, name: string): Promise<DriveFile> {
    return this.json<DriveFile>(`${API}/files/${encodeURIComponent(id)}?fields=${FIELDS}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
    });
  }

  /** Move to Drive's trash (recoverable for 30 days), never a hard delete. */
  async trash(id: string): Promise<void> {
    await this.req(`${API}/files/${encodeURIComponent(id)}?fields=id`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
    });
  }
}
