import { describe, it, expect, beforeEach } from 'vitest';
import { GitHubClient, Http, defaultCommitMessage, normalizeFolder, GitHubError } from '../src/app/github';
import { gitBlobSha } from '../src/core/gitsha';
import { publishFiles } from '../src/core/exports';
import { getCel } from '../src/core/sprite';
import { buildTestSprite } from './fixtures';

/** In-memory stand-in for the parts of the GitHub API we use. */
class FakeGitHub {
  blobs = new Map<string, Uint8Array>();
  trees = new Map<string, Map<string, string>>();
  commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  branch = 'main';
  head = '';
  calls: string[] = [];
  private n = 0;
  constructor() {
    const t = this.id('tree');
    this.trees.set(t, new Map([['README.md', 'readme-sha']]));
    this.head = this.id('commit');
    this.commits.set(this.head, { tree: t, parents: [], message: 'Initial commit' });
  }
  id(kind: string) { return `${kind}${++this.n}`.padEnd(40, '0'); }
  get commitCount() { return this.commits.size; }
  filesAtHead() { return this.trees.get(this.commits.get(this.head)!.tree)!; }

  http: Http = async (method, url, headers, body: any) => {
    expect(headers.Authorization).toBe('Bearer test-token');
    const path = url.replace('https://api.github.com/repos/kralnu90/kralnu-originals', '');
    this.calls.push(`${method} ${path.split('?')[0]}`);
    const ok = (data: any) => ({ status: 200, headers: { 'github-authentication-token-expiration': '2027-03-01 12:00:00 UTC' }, data });
    let m: RegExpMatchArray | null;
    if (method === 'GET' && path === '') return ok({ default_branch: 'main', private: true, full_name: 'kralnu90/kralnu-originals' });
    if (method === 'GET' && path === '/git/ref/heads/main') return ok({ object: { sha: this.head } });
    if (method === 'GET' && (m = path.match(/^\/git\/commits\/(\w+)$/))) return ok({ tree: { sha: this.commits.get(m[1])!.tree } });
    if (method === 'GET' && (m = path.match(/^\/git\/trees\/(\w+)\?recursive=1$/))) {
      return ok({ truncated: false, tree: [...this.trees.get(m[1])!].map(([p, sha]) => ({ path: p, sha, type: 'blob' })) });
    }
    if (method === 'POST' && path === '/git/blobs') {
      const bytes = Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0));
      const sha = await gitBlobSha(bytes);
      this.blobs.set(sha, bytes);
      return { status: 201, headers: {}, data: { sha } };
    }
    if (method === 'POST' && path === '/git/trees') {
      const t = new Map(this.trees.get(body.base_tree));
      for (const e of body.tree) t.set(e.path, e.sha);
      const sha = this.id('tree');
      this.trees.set(sha, t);
      return { status: 201, headers: {}, data: { sha } };
    }
    if (method === 'POST' && path === '/git/commits') {
      const sha = this.id('commit');
      this.commits.set(sha, { tree: body.tree, parents: body.parents, message: body.message });
      return { status: 201, headers: {}, data: { sha } };
    }
    if (method === 'PATCH' && path === '/git/refs/heads/main') {
      if (this.commits.get(body.sha)!.parents[0] !== this.head) return { status: 422, headers: {}, data: { message: 'Update is not a fast forward' } };
      this.head = body.sha;
      return ok({});
    }
    return { status: 404, headers: {}, data: { message: 'Not Found' } };
  };
}

const choice = { sheet: true, png: true, gif: false, source: true, scale: 1, layout: 'row' as const };

describe('GitHub publish', () => {
  let gh: FakeGitHub;
  let client: GitHubClient;
  beforeEach(() => { gh = new FakeGitHub(); client = new GitHubClient(gh.http, 'test-token', 'kralnu90', 'kralnu-originals'); });

  it('publish → change one frame → publish again: only changed files, in one new commit', async () => {
    const sp = buildTestSprite();
    const folder = normalizeFolder('/sprites/characters/');
    expect(folder).toBe('sprites/characters');

    // 1st publish: everything is new, one commit.
    const files1 = publishFiles(sp, folder, choice);
    const plan1 = await client.plan('main', files1);
    expect(plan1.items.map((i) => i.status)).toEqual(['new', 'new', 'new', 'new']);
    const r1 = await client.publish('main', files1, defaultCommitMessage('kpl-test', plan1.items));
    expect(r1.changed).toEqual([
      'sprites/characters/kpl-test-sheet.png', 'sprites/characters/kpl-test-sheet.json',
      'sprites/characters/kpl-test.png', 'sprites/characters/kpl-test.aseprite']);
    expect(gh.commitCount).toBe(2);
    expect(gh.commits.get(gh.head)!.message).toBe('Add kpl-test (sheet, json, png, source)');
    expect(gh.filesAtHead().has('README.md')).toBe(true); // existing files kept

    // Publishing the same sprite again does nothing.
    const again = await client.publish('main', publishFiles(sp, folder, choice), 'noop');
    expect(again.commitSha).toBeNull();
    expect(gh.commitCount).toBe(2);

    // Change one pixel in frame 3 (not frame 1, durations unchanged).
    getCel(sp, sp.layers[1].id, sp.frames[2].id)[0] = 0xff00ff00;
    const files2 = publishFiles(sp, folder, choice);
    const plan2 = await client.plan('main', files2);
    expect(Object.fromEntries(plan2.items.map((i) => [i.path.split('/').pop(), i.status]))).toEqual({
      'kpl-test-sheet.png': 'changed', 'kpl-test-sheet.json': 'same', 'kpl-test.png': 'same', 'kpl-test.aseprite': 'changed' });
    const blobsBefore = gh.calls.filter((c) => c === 'POST /git/blobs').length;
    const r2 = await client.publish('main', files2, defaultCommitMessage('kpl-test', plan2.items));
    expect(r2.changed).toEqual(['sprites/characters/kpl-test-sheet.png', 'sprites/characters/kpl-test.aseprite']);
    expect(gh.calls.filter((c) => c === 'POST /git/blobs').length - blobsBefore).toBe(2); // only 2 uploads
    expect(gh.commitCount).toBe(3); // exactly one new commit
    expect(gh.commits.get(gh.head)!.message).toBe('Update kpl-test (sheet, source)');
    expect(gh.commits.get(gh.head)!.parents).toEqual([r1.commitSha]);
    expect(client.tokenExpires).toBe('2027-03-01T12:00:00.000Z');
  });

  it('retries when the branch moved during publishing', async () => {
    const sp = buildTestSprite();
    const realHttp = gh.http;
    let sneaked = false;
    client = new GitHubClient(async (m, u, h, b) => {
      if (m === 'PATCH' && !sneaked) {
        sneaked = true; // someone else pushes just before us
        const other = gh.id('commit');
        gh.commits.set(other, { tree: gh.commits.get(gh.head)!.tree, parents: [gh.head], message: 'other' });
        gh.head = other;
      }
      return realHttp(m, u, h, b);
    }, 'test-token', 'kralnu90', 'kralnu-originals');
    const r = await client.publish('main', publishFiles(sp, 'sprites', choice), 'Add');
    expect(r.commitSha).not.toBeNull();
    expect(gh.commits.get(gh.head)!.message).toBe('Add');
    expect(gh.commits.get(gh.commits.get(gh.head)!.parents[0])!.message).toBe('other');
  });

  it('turns HTTP problems into clear errors', async () => {
    const fail = (status: number): Http => async () => ({ status, headers: {}, data: { message: 'x' } });
    await expect(new GitHubClient(fail(401), 't', 'a', 'b').repoInfo()).rejects.toThrow(/did not accept the token/);
    await expect(new GitHubClient(fail(403), 't', 'a', 'b').repoInfo()).rejects.toThrow(/Contents: Read and write/);
    await expect(new GitHubClient(fail(404), 't', 'a', 'b').repoInfo()).rejects.toThrow(/Not found/);
    const offline = new GitHubClient(async () => { throw new TypeError('Failed to fetch'); }, 't', 'a', 'b');
    await expect(offline.repoInfo()).rejects.toMatchObject({ offline: true });
    await expect(offline.repoInfo()).rejects.toBeInstanceOf(GitHubError);
  });

  it('git blob sha matches git', async () => {
    // `printf 'hello\n' | git hash-object --stdin`
    expect(await gitBlobSha(new TextEncoder().encode('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });

  it('cleans up folder paths', () => {
    expect(normalizeFolder(' /sprites//items/ ')).toBe('sprites/items');
    expect(normalizeFolder('../secret/./x')).toBe('secret/x');
    expect(normalizeFolder('')).toBe('');
  });
});
