import { h, openPanel, toast, confirmDialog } from './dom';
import { driveConfig, saveDriveConfig, syncNow } from '../app/sync/service';
import { connectGoogle, disconnectGoogle } from '../app/sync/googleAuth';
import { isNative } from '../app/platform';
import { blip } from '../app/sound';

const ago = (t: number | null) => {
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString();
};

export function driveStatusText(): string {
  const c = driveConfig();
  if (!c.connected) return c.webClientId ? 'Not connected' : 'Not set up';
  return `${c.email ?? 'Connected'} · synced ${ago(c.lastSync)}`;
}

export function openDrivePanel(onChange: () => void = () => {}) {
  openPanel('Google Drive', (body, panel) => {
    const c = driveConfig();
    const idIn = h('input', { class: 'text-input', type: 'text', value: c.webClientId, placeholder: '1234…-abc.apps.googleusercontent.com', autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const devIn = h('input', { class: 'text-input', type: 'text', value: c.deviceName, maxlength: 20, autocapitalize: 'off' }) as HTMLInputElement;
    const status = h('p', { class: 'hint' }, driveStatusText() + (c.lastResult ? ` · ${c.lastResult}` : ''));
    devIn.onchange = () => saveDriveConfig({ deviceName: devIn.value.trim().toLowerCase() || 'phone' });

    const connect = async () => {
      const id = idIn.value.trim();
      if (!/\.apps\.googleusercontent\.com$/.test(id)) { toast('Paste the Web client ID (ends with .apps.googleusercontent.com)', 3000); return; }
      saveDriveConfig({ webClientId: id });
      if (!isNative()) { toast('Google sign-in works in the Android app, not in a browser', 3000); return; }
      try {
        const { email } = await connectGoogle(id);
        saveDriveConfig({ connected: true, email });
        blip('ok');
        toast('Google Drive connected – syncing…');
        panel.close();
        onChange();
        await syncNow();
        onChange();
      } catch (e) {
        blip('error');
        status.textContent = `Could not connect: ${(e as Error).message}`;
      }
    };

    body.append(
      h('p', {}, 'Sprites save on this device first, then sync with the "Pixel Projects" folder on your Kralnu Games Google Drive. Game-ready exports can go to "Game Assets".'),
      h('p', { class: 'hint' }, 'Permission used: only files this app (or your rclone on the laptop) created. The app can\'t see the rest of your Drive.'),
      h('label', { class: 'field' }, h('span', {}, 'Web client ID (from your Google Cloud project – see docs/GOOGLE_DRIVE_SETUP.md)'), idIn),
      h('label', { class: 'field' }, h('span', {}, 'This device\'s name (used in conflict copies)'), devIn),
      status,
      h('div', { class: 'row-btns' },
        c.connected
          ? h('button', { class: 'btn btn-danger', onclick: async () => {
            if (!(await confirmDialog('Disconnect Drive?', 'Stop syncing on this device? Your sprites stay on the device and on Drive.', 'Disconnect', true))) return;
            await disconnectGoogle();
            saveDriveConfig({ connected: false, email: null });
            panel.close(); onChange();
          } }, 'Disconnect')
          : null,
        c.connected
          ? h('button', { class: 'btn btn-primary', onclick: async () => { status.textContent = 'Syncing…'; await syncNow(); status.textContent = driveStatusText() + ` · ${driveConfig().lastResult}`; onChange(); } }, 'Sync now')
          : h('button', { class: 'btn btn-primary', onclick: connect }, 'Connect Google account')),
    );
  });
}
