import { Network } from '@capacitor/network';
import { listQueue, putQueued, removeQueued, newId, QueuedPublish } from './storage';
import { githubClient, saveGithubConfig } from './githubConfig';
import { GitHubError, PublishFile } from './github';

// Publishes made while offline wait here and are sent when the connection
// returns. Each one is re-checked at send time, so only files that still
// differ from GitHub are uploaded (one commit per queued publish).

let running = false;
const listeners = new Set<(msg: string) => void>();
export const onQueueMessage = (fn: (msg: string) => void) => { listeners.add(fn); return () => listeners.delete(fn); };
const say = (m: string) => listeners.forEach((fn) => fn(m));

export async function isOnline(): Promise<boolean> {
  try { return (await Network.getStatus()).connected; } catch { return navigator.onLine; }
}

export async function queuePublish(q: Omit<QueuedPublish, 'id' | 'createdAt' | 'files'>, files: PublishFile[]) {
  await putQueued({ ...q, files, id: newId(), createdAt: Date.now() });
}

export async function queueCount() { return (await listQueue()).length; }

export async function processQueue(): Promise<void> {
  if (running || !(await isOnline())) return;
  running = true;
  try {
    const client = await githubClient();
    if (!client) return;
    for (const q of await listQueue()) {
      if (q.owner !== client.owner || q.repo !== client.repo) { client.owner = q.owner; client.repo = q.repo; }
      try {
        const r = await client.publish(q.branch, q.files, q.message);
        await removeQueued(q.id);
        if (client.tokenExpires) saveGithubConfig({ tokenExpires: client.tokenExpires });
        say(r.commitSha ? `Published "${q.name}" (${r.changed.length} file${r.changed.length === 1 ? '' : 's'})` : `"${q.name}" was already up to date on GitHub`);
      } catch (e) {
        if (e instanceof GitHubError && e.offline) break; // still offline: try again later
        await putQueued({ ...q, lastError: (e as Error).message });
        say(`Queued publish of "${q.name}" failed: ${(e as Error).message}`);
        break;
      }
    }
  } finally {
    running = false;
  }
}

/** Send queued publishes on launch, when the connection comes back, and on resume. */
export function startPublishQueue() {
  processQueue();
  Network.addListener('networkStatusChange', (s) => { if (s.connected) processQueue(); })
    .catch(() => window.addEventListener('online', () => processQueue()));
}
