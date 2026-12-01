import { Editor } from '../editor/editor';
import { publishFiles } from '../core/exports';
import { h, openPanel, toast, confirmDialog, toggleRow, esc } from './dom';
import { icon } from './icons';
import { githubClient, githubConfig, saveGithubConfig, publishPrefs, savePublishPrefs, tokenDaysLeft } from '../app/githubConfig';
import { GitHubError, PlanItem, defaultCommitMessage, normalizeFolder } from '../app/github';
import { isOnline, queuePublish, queueCount, processQueue } from '../app/publishQueue';
import { openGithubSetup, tokenStatusText } from './githubSetup';
import { openExternal } from '../app/platform';
import { blip } from '../app/sound';

const FOLDERS = ['sprites/characters', 'sprites/enemies', 'sprites/items', 'tiles', 'ui', 'effects'];

export function openPublishPanel(ed: Editor, projectId: string) {
  const cfg = githubConfig();
  if (!cfg.hasToken) { openGithubSetup(() => openPublishPanel(ed, projectId)); return; }

  openPanel('Publish to GitHub', (body, panel) => {
    const sp = ed.sprite;
    const prefs = publishPrefs(projectId);
    const folderIn = h('input', { class: 'text-input', type: 'text', value: prefs.folder, autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const chips = h('div', { class: 'chips' }, ...FOLDERS.map((f) => h('button', { class: 'chip', onclick: () => { folderIn.value = f; reset(); } }, f)));
    const scaleRow = h('div', { class: 'chips' });
    const result = h('div', { class: 'publish-result' });
    const queueNote = h('p', { class: 'hint' });
    const save = () => savePublishPrefs(projectId, { ...prefs, folder: normalizeFolder(folderIn.value) });
    const reset = () => { save(); result.replaceChildren(checkBtn); };

    const renderScale = () => scaleRow.replaceChildren(...[1, 2, 4].map((s) => h('button', {
      class: `chip ${prefs.scale === s ? 'on' : ''}`, onclick: () => { prefs.scale = s; renderScale(); reset(); },
    }, `${s}×`)));
    folderIn.addEventListener('input', () => reset());

    const files = () => publishFiles(sp, normalizeFolder(folderIn.value), prefs);

    const checkBtn = h('button', { class: 'btn btn-primary wide', onclick: () => check() }, 'Check what will change');

    async function check() {
      const fl = files();
      if (!fl.length) { toast('Choose at least one thing to publish'); return; }
      save();
      result.replaceChildren(h('p', { class: 'hint' }, 'Comparing with GitHub…'));
      const client = await githubClient();
      if (!client) return;
      const branch = githubConfig().branch || 'main';
      let items: PlanItem[];
      if (!(await isOnline())) return showOffline(fl, branch);
      try {
        items = (await client.plan(branch, fl)).items;
        if (client.tokenExpires) saveGithubConfig({ tokenExpires: client.tokenExpires });
      } catch (e) {
        if (e instanceof GitHubError && e.offline) return showOffline(fl, branch);
        blip('error');
        result.replaceChildren(h('p', { class: 'error-text' }, (e as Error).message), h('button', { class: 'btn wide', onclick: () => openGithubSetup() }, 'GitHub settings'));
        return;
      }
      const todo = items.filter((i) => i.status !== 'same');
      const msg = h('textarea', { class: 'text-input commit-msg', rows: 2, maxlength: 200 }) as HTMLTextAreaElement;
      msg.value = defaultCommitMessage(sp.name, items);
      const list = h('div', { class: 'plan-list' }, ...items.map((i) => h('div', { class: `plan-row ${i.status}` },
        h('span', { class: `badge ${i.status}` }, i.status === 'same' ? 'same' : i.status === 'new' ? 'NEW' : 'CHANGED'),
        h('code', {}, i.path),
        h('small', {}, i.size < 1024 ? `${i.size} B` : `${(i.size / 1024).toFixed(1)} KB`))));
      if (!todo.length) {
        result.replaceChildren(list, h('p', { class: 'ok-text' }, 'Everything is already up to date on GitHub.'));
        return;
      }
      const go = h('button', { class: 'btn btn-primary wide' }, `Publish ${todo.length} file${todo.length > 1 ? 's' : ''} as one commit`);
      go.onclick = async () => {
        const repoKey = `${client.owner}/${client.repo}`;
        const c = githubConfig();
        if (!c.confirmedRepos.includes(repoKey)) {
          // First publish to this repo: confirm where it's going (and warn if it's public).
          let isPrivate = true;
          try { isPrivate = (await client.repoInfo()).private; } catch { /* checked again on publish */ }
          const ok = await confirmDialog(isPrivate ? 'First publish' : '⚠️ This repo is PUBLIC',
            isPrivate
              ? `Files will be committed to ${repoKey} (private). Only the files listed are sent – never reference images or anything else.`
              : `${repoKey} is PUBLIC: anyone on the internet can see these files. Only the files listed are sent – never reference images or anything else. Continue?`,
            'Publish');
          if (!ok) return;
          saveGithubConfig({ confirmedRepos: [...c.confirmedRepos, repoKey] });
        }
        go.disabled = true;
        go.textContent = 'Publishing…';
        try {
          const r = await client.publish(branch, fl, msg.value.trim() || defaultCommitMessage(sp.name, items));
          if (client.tokenExpires) saveGithubConfig({ tokenExpires: client.tokenExpires });
          blip('ok');
          result.replaceChildren(
            h('p', { class: 'ok-text' }, r.commitSha ? `Published ${r.changed.length} file${r.changed.length > 1 ? 's' : ''} in one commit.` : 'Already up to date.'),
            ...(r.url ? [h('button', { class: 'btn wide', onclick: () => openExternal(r.url!) }, 'View the commit on GitHub')] : []));
        } catch (e) {
          if (e instanceof GitHubError && e.offline) return showOffline(fl, branch, msg.value);
          blip('error');
          go.disabled = false;
          go.textContent = 'Try again';
          result.append(h('p', { class: 'error-text' }, (e as Error).message));
        }
      };
      result.replaceChildren(list, h('label', { class: 'field' }, h('span', {}, 'Commit message'), msg), go);
    }

    function showOffline(fl: { path: string; data: Uint8Array }[], branch: string, message?: string) {
      const c = githubConfig();
      result.replaceChildren(
        h('p', {}, 'You\'re offline. Queue this publish and it will be sent automatically when you\'re back online (only files that still differ are uploaded).'),
        h('button', { class: 'btn btn-primary wide', onclick: async () => {
          await queuePublish({ name: sp.name, owner: c.owner, repo: c.repo, branch, message: message || `Update ${sp.name}` }, fl);
          blip('ok'); toast('Publish queued'); panel.close();
        } }, 'Queue publish'));
    }

    const days = tokenDaysLeft();
    body.append(
      h('div', { class: 'repo-line', html: `${icon('share')}<span><b>${esc(cfg.owner)}/${esc(cfg.repo)}</b><small>${esc(cfg.branch || 'default branch')} · ${esc(tokenStatusText())}</small></span>` }),
      ...(days != null && days < 14 ? [h('p', { class: 'error-text' }, days < 0 ? 'Your GitHub token has expired. Make a new one in GitHub settings.' : `Your GitHub token expires in ${days} day${days === 1 ? '' : 's'}. Make a new one soon.`)] : []),
      h('label', { class: 'field' }, h('span', {}, 'Folder in the repo (remembered for this sprite)'), folderIn),
      chips,
      h('h3', {}, 'What to publish'),
      toggleRow('Sprite sheet + JSON', prefs.sheet, (v) => { prefs.sheet = v; reset(); }, 'Game-ready: loads directly in your web games'),
      toggleRow('PNG (frame 1)', prefs.png, (v) => { prefs.png = v; reset(); }),
      toggleRow('GIF preview', prefs.gif, (v) => { prefs.gif = v; reset(); }),
      toggleRow('.aseprite source', prefs.source, (v) => { prefs.source = v; reset(); }, 'Optional: the editable file'),
      h('h3', {}, 'Size'), scaleRow,
      result,
      queueNote,
      h('div', { class: 'row-btns' }, h('button', { class: 'btn', onclick: () => { panel.close(); openGithubSetup(); } }, 'GitHub settings')),
    );
    renderScale();
    reset();
    queueCount().then((n) => {
      if (!n) return;
      queueNote.replaceChildren(`${n} queued publish${n > 1 ? 'es' : ''} waiting to send. `,
        h('button', { class: 'btn btn-small', onclick: () => { processQueue(); toast('Trying now…'); } }, 'Send now'));
    });
  }, { wide: true });
}
