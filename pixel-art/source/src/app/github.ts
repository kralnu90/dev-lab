// GitHub publishing with the REST "Git data" API, so several files land in
// ONE commit and unchanged files are skipped.
//
//   ref -> commit -> tree (what's there now)
//   compare git blob shas -> upload only changed blobs
//   new tree (based on the old one) -> new commit -> move the branch

import { gitBlobSha, toBase64 } from '../core/gitsha';

export interface HttpResponse { status: number; headers: Record<string, string>; data: any; }
export type Http = (method: string, url: string, headers: Record<string, string>, body?: unknown) => Promise<HttpResponse>;

export class GitHubError extends Error {
  constructor(message: string, public status = 0, public offline = false) { super(message); }
}

export interface PublishFile { path: string; data: Uint8Array; }
export interface PlanItem { path: string; status: 'new' | 'changed' | 'same'; size: number; sha: string; }
export interface Plan { items: PlanItem[]; headSha: string; treeSha: string; branch: string; }
export interface PublishResult { commitSha: string | null; url: string | null; changed: string[]; }

export function normalizeFolder(folder: string): string {
  return folder.trim().replace(/\\/g, '/').split('/').map((p) => p.trim()).filter((p) => p && p !== '.' && p !== '..').join('/');
}

export class GitHubClient {
  /** Expiry reported by GitHub for fine-grained tokens (ISO string), if seen. */
  tokenExpires: string | null = null;

  constructor(private http: Http, private token: string, public owner: string, public repo: string) {}

  private async call(method: string, path: string, body?: unknown): Promise<any> {
    const url = path.startsWith('http') ? path : `https://api.github.com/repos/${this.owner}/${this.repo}${path}`;
    let res: HttpResponse;
    try {
      res = await this.http(method, url, {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      }, body);
    } catch {
      throw new GitHubError('Could not reach GitHub. Check your connection.', 0, true);
    }
    const exp = Object.entries(res.headers || {}).find(([k]) => k.toLowerCase() === 'github-authentication-token-expiration')?.[1];
    if (exp) {
      const t = Date.parse(exp.replace(' UTC', 'Z').replace(' ', 'T'));
      if (!Number.isNaN(t)) this.tokenExpires = new Date(t).toISOString();
    }
    if (res.status >= 200 && res.status < 300) return res.data;
    const msg = typeof res.data === 'object' && res.data?.message ? res.data.message : '';
    if (res.status === 401) throw new GitHubError('GitHub did not accept the token (it may have expired or been revoked).', 401);
    if (res.status === 403) throw new GitHubError(`GitHub refused this. The token needs "Contents: Read and write" on ${this.owner}/${this.repo}. ${msg}`.trim(), 403);
    if (res.status === 404) throw new GitHubError(`Not found: ${this.owner}/${this.repo}. Check the repo name and that the token includes this repo.`, 404);
    if (res.status === 409) throw new GitHubError('The repository is empty. Add any file (e.g. a README) on GitHub first.', 409);
    throw new GitHubError(`GitHub error ${res.status}${msg ? `: ${msg}` : ''}`, res.status);
  }

  async repoInfo(): Promise<{ defaultBranch: string; private: boolean; fullName: string }> {
    const r = await this.call('GET', '');
    return { defaultBranch: r.default_branch, private: !!r.private, fullName: r.full_name };
  }

  /** Work out which files are new, changed or the same as on the branch. */
  async plan(branch: string, files: PublishFile[]): Promise<Plan> {
    const ref = await this.call('GET', `/git/ref/heads/${encodeURIComponent(branch)}`);
    const headSha: string = ref.object.sha;
    const commit = await this.call('GET', `/git/commits/${headSha}`);
    const treeSha: string = commit.tree.sha;
    const tree = await this.call('GET', `/git/trees/${treeSha}?recursive=1`);
    const remote = new Map<string, string>();
    for (const e of tree.tree ?? []) if (e.type === 'blob') remote.set(e.path, e.sha);
    const items: PlanItem[] = [];
    for (const f of files) {
      const sha = await gitBlobSha(f.data);
      let theirs = remote.get(f.path);
      if (theirs === undefined && tree.truncated) {
        // Huge repo: the tree listing was cut short, so ask about this one file.
        try { theirs = (await this.call('GET', `/contents/${f.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`)).sha; }
        catch (e) { if (!(e instanceof GitHubError && e.status === 404)) throw e; }
      }
      items.push({ path: f.path, size: f.data.length, sha, status: theirs === undefined ? 'new' : theirs === sha ? 'same' : 'changed' });
    }
    return { items, headSha, treeSha, branch };
  }

  /** Push every new/changed file as a single commit. */
  async publish(branch: string, files: PublishFile[], message: string, attempt = 0): Promise<PublishResult> {
    const plan = await this.plan(branch, files);
    const todo = plan.items.filter((i) => i.status !== 'same');
    if (!todo.length) return { commitSha: null, url: null, changed: [] };
    const entries = [];
    for (const item of todo) {
      const f = files.find((x) => x.path === item.path)!;
      const blob = await this.call('POST', '/git/blobs', { content: toBase64(f.data), encoding: 'base64' });
      entries.push({ path: item.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const tree = await this.call('POST', '/git/trees', { base_tree: plan.treeSha, tree: entries });
    const commit = await this.call('POST', '/git/commits', { message, tree: tree.sha, parents: [plan.headSha] });
    try {
      await this.call('PATCH', `/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: false });
    } catch (e) {
      // Someone pushed in the meantime (422 = not a fast-forward): start again once.
      if (e instanceof GitHubError && e.status === 422 && attempt < 2) return this.publish(branch, files, message, attempt + 1);
      throw e;
    }
    return { commitSha: commit.sha, url: `https://github.com/${this.owner}/${this.repo}/commit/${commit.sha}`, changed: todo.map((t) => t.path) };
  }
}

/** Default commit message, e.g. "Update hero-walk (sheet, json)". */
export function defaultCommitMessage(name: string, items: PlanItem[]): string {
  const todo = items.filter((i) => i.status !== 'same');
  const allNew = todo.length > 0 && todo.every((i) => i.status === 'new');
  const kinds = [...new Set(todo.map((i) => {
    const n = i.path.split('/').pop()!;
    if (n.endsWith('.json')) return 'json';
    if (n.includes('-sheet')) return 'sheet';
    if (n.endsWith('.gif')) return 'gif';
    if (n.endsWith('.aseprite')) return 'source';
    return 'png';
  }))];
  return `${allNew ? 'Add' : 'Update'} ${name}${kinds.length ? ` (${kinds.join(', ')})` : ''}`;
}
