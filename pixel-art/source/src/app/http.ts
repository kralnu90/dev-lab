import { CapacitorHttp } from '@capacitor/core';
import { isNative } from './platform';
import type { Http } from './github';

/**
 * HTTP for API calls. On Android we use Capacitor's native HTTP, which isn't
 * limited by browser CORS rules (so we can read headers like GitHub's token
 * expiry). In a browser we use fetch.
 */
export const http: Http = async (method, url, headers, body) => {
  if (isNative()) {
    const res = await CapacitorHttp.request({ method, url, headers, data: body, connectTimeout: 15000, readTimeout: 30000 });
    let data = res.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { /* not JSON */ } }
    return { status: res.status, headers: res.headers ?? {}, data };
  }
  const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const out: Record<string, string> = {};
  res.headers.forEach((v, k) => { out[k] = v; });
  const text = await res.text();
  let data: unknown = text;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, headers: out, data };
};
