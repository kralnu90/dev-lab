// Google sign-in for Drive (Android). Uses the "Web client ID" from your own
// Google Cloud project (not a secret) and asks only for the drive.file scope.
import { SocialLogin } from '@capgo/capacitor-social-login';
import { DRIVE_FILE_SCOPE } from './drive';

let initFor = '';
let cached: { token: string; at: number } | null = null;
const TOKEN_LIFETIME_MS = 50 * 60 * 1000; // Google tokens last ~60 min

async function init(webClientId: string) {
  if (initFor === webClientId) return;
  await SocialLogin.initialize({ google: { webClientId, mode: 'online' } });
  initFor = webClientId;
}

/** Interactive sign-in: shows Google's account picker and the Drive permission screen. */
export async function connectGoogle(webClientId: string): Promise<{ email: string | null }> {
  await init(webClientId);
  const res: any = await SocialLogin.login({ provider: 'google', options: { scopes: [DRIVE_FILE_SCOPE] } });
  const r = res?.result ?? {};
  const token = r.accessToken?.token;
  if (!token) throw new Error('Google did not grant Drive access. Try again and allow access to "files created with this app".');
  cached = { token, at: Date.now() };
  return { email: r.profile?.email ?? null };
}

/** A valid access token, refreshed silently when needed. */
export async function googleToken(webClientId: string, force = false): Promise<string> {
  if (!force && cached && Date.now() - cached.at < TOKEN_LIFETIME_MS) return cached.token;
  await init(webClientId);
  try {
    const c: any = await SocialLogin.getAuthorizationCode({ provider: 'google' });
    if (c?.accessToken) { cached = { token: c.accessToken, at: Date.now() }; return c.accessToken; }
  } catch { /* fall through to an interactive sign-in */ }
  const res: any = await SocialLogin.login({ provider: 'google', options: { scopes: [DRIVE_FILE_SCOPE], forceRefreshToken: force } });
  const token = res?.result?.accessToken?.token;
  if (!token) throw new Error('Google Drive sign-in is needed. Open Settings → Google Drive.');
  cached = { token, at: Date.now() };
  return token;
}

export async function disconnectGoogle() {
  cached = null;
  try { await SocialLogin.logout({ provider: 'google' }); } catch { /* not signed in */ }
}
