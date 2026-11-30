import { h, openPanel, toast, confirmDialog } from './dom';
import { githubConfig, saveGithubConfig, saveToken, forgetToken, githubClient, tokenDaysLeft } from '../app/githubConfig';
import { GitHubError } from '../app/github';
import { openExternal } from '../app/platform';
import { blip } from '../app/sound';

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

export function tokenStatusText(): string {
  const cfg = githubConfig();
  if (!cfg.hasToken) return 'Not set up';
  const d = tokenDaysLeft();
  if (d == null) return 'Token saved (expiry unknown)';
  if (d < 0) return 'Token EXPIRED – make a new one';
  return `Token saved · expires in ${d} day${d === 1 ? '' : 's'}`;
}

/** GitHub publishing setup: repo, branch and the fine-grained token. */
export function openGithubSetup(onDone: () => void = () => {}) {
  openPanel('GitHub publishing', (body, panel) => {
    const cfg = githubConfig();
    const repoIn = h('input', { class: 'text-input', type: 'text', value: `${cfg.owner}/${cfg.repo}`, autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const branchIn = h('input', { class: 'text-input', type: 'text', value: cfg.branch, placeholder: 'default branch', autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const tokenIn = h('input', { class: 'text-input', type: 'password', placeholder: cfg.hasToken ? 'Saved – paste a new one to replace' : 'github_pat_…', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const expiryIn = h('input', { class: 'text-input', type: 'date', value: cfg.tokenExpires ? cfg.tokenExpires.slice(0, 10) : '' }) as HTMLInputElement;
    const status = h('p', { class: 'hint' }, tokenStatusText());

    const save = async () => {
      const m = /^\s*([\w.-]+)\/([\w.-]+)\s*$/.exec(repoIn.value);
      if (!m) { toast('Repo should look like owner/name'); return; }
      saveGithubConfig({ owner: m[1], repo: m[2], branch: branchIn.value.trim(), tokenExpires: expiryIn.value ? new Date(expiryIn.value + 'T12:00:00Z').toISOString() : githubConfig().tokenExpires });
      if (tokenIn.value.trim()) {
        if (!/^(github_pat_|ghp_)/.test(tokenIn.value.trim())) {
          if (!(await confirmDialog('Unusual token', 'That doesn\'t look like a GitHub token (they start with github_pat_). Save it anyway?', 'Save'))) return;
        }
        await saveToken(tokenIn.value);
        tokenIn.value = '';
      }
      // Check access straight away.
      const client = await githubClient();
      if (!client) { toast('Saved. Add a token to publish.'); panel.close(); onDone(); return; }
      try {
        toast('Checking access…');
        const info = await client.repoInfo();
        if (client.tokenExpires) saveGithubConfig({ tokenExpires: client.tokenExpires });
        if (!branchIn.value.trim()) saveGithubConfig({ branch: info.defaultBranch });
        blip('ok');
        toast(`Connected to ${info.fullName} (${info.private ? 'private' : 'PUBLIC'})`, 2500);
        panel.close();
        onDone();
      } catch (e) {
        blip('error');
        status.textContent = (e as Error).message;
        if (e instanceof GitHubError && e.offline) toast('Saved. Could not check access while offline.');
      }
    };

    body.append(
      h('p', {}, 'Publish pushes finished sprites to your asset repo as one commit. It uses a fine-grained token that can only touch that one repo.'),
      h('button', { class: 'btn wide', onclick: () => openExternal(TOKEN_URL) }, 'Create a token on GitHub'),
      h('p', { class: 'hint' }, 'Settings for the token: Repository access → Only select repositories → your asset repo. Permissions → Contents → Read and write. Full steps: docs/GITHUB_TOKEN.md.'),
      h('label', { class: 'field' }, h('span', {}, 'Repository'), repoIn),
      h('label', { class: 'field' }, h('span', {}, 'Branch'), branchIn),
      h('label', { class: 'field' }, h('span', {}, 'Token'), tokenIn),
      h('label', { class: 'field' }, h('span', {}, 'Token expiry date (filled in automatically when possible)'), expiryIn),
      status,
      h('p', { class: 'hint' }, 'The token is stored encrypted on this device only (Android Keystore). It is never synced, exported or put in the app code.'),
      h('div', { class: 'row-btns' },
        cfg.hasToken ? h('button', { class: 'btn btn-danger', onclick: async () => {
          if (!(await confirmDialog('Remove token?', 'Remove the saved GitHub token from this device? (You can also revoke it on GitHub.)', 'Remove', true))) return;
          await forgetToken(); status.textContent = tokenStatusText(); toast('Token removed');
        } }, 'Remove token') : null,
        h('button', { class: 'btn btn-primary', onclick: save }, 'Save & check')),
    );
  });
}
