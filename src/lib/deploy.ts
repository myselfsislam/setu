// Pure helpers for lazy-sheet failure classification (ADR-006 §5, UX Q12, architecture §13).
import type { DeployProbe } from './types.ts';

/** Entry chunk named by an index.html: the module script under /assets/. Origin stripped. */
export function entryOf(html: string): string | null {
  const m = /<script[^>]*type="module"[^>]*src="([^"]*\/assets\/[^"]+\.js)"/.exec(html)
    ?? /<script[^>]*src="([^"]*\/assets\/[^"]+\.js)"[^>]*type="module"/.exec(html);
  return m ? m[1].replace(/^https?:\/\/[^/]+/, '') : null;
}

/** 'offline' when offline; 'stale' when a deploy replaced the chunks (probe 'new'); 'failed' (Try again) on the same
 *  build; probe 'unknown' -> 'failed' on attempt 1 and 'stale' from attempt 2. */
export function sheetFailure(online: boolean, attempt: number, probe: DeployProbe): 'offline' | 'failed' | 'stale' {
  if (!online) return 'offline';
  if (probe === 'new') return 'stale';
  if (probe === 'same') return 'failed';
  return attempt >= 2 ? 'stale' : 'failed';
}

/** The same-origin chunk URL named in a failed dynamic import's error message, or null. Chromium ("Failed to fetch
 *  dynamically imported module: <url>") and Firefox ("error loading dynamically imported module: <url>") name it;
 *  WebKit does not, and WebKit re-fetches a failed import anyway. Only /assets/*.js on `origin` is accepted. */
export function failedChunkUrl(err: unknown, origin: string): string | null {
  const m = /(https?:\/\/[^\s'"]+?\/assets\/[\w.-]+\.js)(?![\w.-])/.exec(String((err as { message?: unknown })?.message ?? ''));
  return m && m[1].startsWith(origin + '/') ? m[1] : null;
}
