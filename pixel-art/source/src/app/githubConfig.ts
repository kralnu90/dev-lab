import { localGet, localSet } from './settings';
import { getSecret, setSecret, removeSecret } from './secrets';
import { GitHubClient } from './github';
import { http } from './http';
import type { PublishChoice } from '../core/exports';

export interface GitHubConfig {
  owner: string;
  repo: string;
  branch: string;
  /** ISO date the token expires (from GitHub, or typed in). */
  tokenExpires: string | null;
  hasToken: boolean;
  /** Repos the user has already confirmed publishing to. */
  confirmedRepos: string[];
}

const KEY = 'kdl:pixel-art:github.v1';
const TOKEN = 'githubToken';
const DEFAULTS: GitHubConfig = { owner: 'kralnu90', repo: 'kralnu-originals', branch: '', tokenExpires: null, hasToken: false, confirmedRepos: [] };

export const githubConfig = (): GitHubConfig => ({ ...DEFAULTS, ...localGet<Partial<GitHubConfig>>(KEY, {}) });
export const saveGithubConfig = (patch: Partial<GitHubConfig>) => localSet(KEY, { ...githubConfig(), ...patch });

export async function saveToken(token: string) { await setSecret(TOKEN, token.trim()); saveGithubConfig({ hasToken: true }); }
export async function forgetToken() { await removeSecret(TOKEN); saveGithubConfig({ hasToken: false, tokenExpires: null }); }

export async function githubClient(): Promise<GitHubClient | null> {
  const cfg = githubConfig();
  const token = await getSecret(TOKEN);
  if (!token) return null;
  return new GitHubClient(http, token, cfg.owner, cfg.repo);
}

/** Days until the token expires (negative = expired), or null if unknown. */
export function tokenDaysLeft(): number | null {
  const e = githubConfig().tokenExpires;
  if (!e) return null;
  return Math.floor((Date.parse(e) - Date.now()) / 86400000);
}

// Per-project publish preferences (folder + what to include).
export interface ProjectPublishPrefs extends PublishChoice { folder: string; }
const PREFS = 'kdl:pixel-art:publishPrefs.v1';
export const DEFAULT_PREFS: ProjectPublishPrefs = { folder: 'sprites', sheet: true, png: true, gif: false, source: false, scale: 1, layout: 'row' };
export const publishPrefs = (projectId: string): ProjectPublishPrefs => ({ ...DEFAULT_PREFS, ...(localGet<Record<string, ProjectPublishPrefs>>(PREFS, {})[projectId] ?? {}) });
export function savePublishPrefs(projectId: string, p: ProjectPublishPrefs) {
  const all = localGet<Record<string, ProjectPublishPrefs>>(PREFS, {});
  all[projectId] = p;
  localSet(PREFS, all);
}
