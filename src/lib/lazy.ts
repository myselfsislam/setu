// The ONLY place that dynamically imports IsaSheet / ImportSheet (ADR-006). Eager and tiny.
import type { DeployProbe, SheetKind } from './types.ts';
import { entryOf, failedChunkUrl } from './deploy.ts';

export { entryOf, sheetFailure } from './deploy.ts';

type SheetModule = { default: unknown };
const LOADERS: Record<SheetKind, () => Promise<SheetModule>> = {
  isa: () => import('../components/IsaSheet.svelte'),
  import: () => import('../components/ImportSheet.svelte'),
  money: () => import('../components/MoneySheet.svelte'),
  holding: () => import('../components/HoldingSheet.svelte'),
  account: () => import('../components/AccountSheet.svelte'),
  quick: () => import('../components/QuickSheet.svelte'),
  spend: () => import('../components/AddSpendSheet.svelte'),
};
const cache = new Map<SheetKind, Promise<SheetModule>>();
const failedBefore = new Set<SheetKind>();
/** Why each sheet last failed. The guard below stops Vite rethrowing, so a failed import resolves to undefined. */
const reason: Partial<Record<SheetKind, unknown>> = {};
const must = (kind: SheetKind) => (m?: SheetModule) => { if (!m) throw reason[kind]; return m; };

/** One cached promise per kind; a rejection clears it so Retry re-imports (L-15b).
 *  Chromium 160 caches a failed dynamic import in its module map, so re-importing the same URL never touches the
 *  network again (found by the golden-path smoke test, 2026-12-13). On a repeat failure we therefore import the same
 *  chunk under a cache-busting query. The Vite loader runs first, so the sheet's CSS preload is retried too; the
 *  chunk's own imports resolve to the already-loaded app chunk, so no state is duplicated. */
export function loadSheet(kind: SheetKind): Promise<SheetModule> {
  let p = cache.get(kind);
  if (!p) {
    p = LOADERS[kind]().then(must(kind))
      .catch((e: unknown) => {
        const url = failedBefore.has(kind) ? failedChunkUrl(e, location.origin) : null;
        if (!url) throw e;
        return import(/* @vite-ignore */ `${url}?retry=${Date.now()}`) as Promise<SheetModule>;
      })
      .then(must(kind))
      .then(m => { failedBefore.delete(kind); return m; }, (e: unknown) => {
        failedBefore.add(kind);
        cache.delete(kind);
        throw e;
      });
    cache.set(kind, p);
  }
  return p;
}

let prefetched = false;
/** Once, on idle, after the app first renders, so the forms also open without a connection. Failures are silent; a tap retries. */
export function prefetchSheets(): void {
  if (prefetched || typeof window === 'undefined') return;
  prefetched = true;
  const run = () => { for (const k of Object.keys(LOADERS) as SheetKind[]) loadSheet(k).catch(() => {}); void loadReminders(); void loadIndmoney(); };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(run, { timeout: 3000 }); else setTimeout(run, 1500);
}

/** The reminders card at the end of Bills. Without a connection on a first visit it is simply not there. */
export const loadReminders = () => import('../components/RemindersCard.svelte').then(m => m?.default ?? null, () => null);

/** The INDmoney table in Wealth, the same way. */
export const loadIndmoney = () => import('../components/IndmoneyCard.svelte').then(m => m?.default ?? null, () => null);

/** Live fund and share prices, and growth on EPF or fixed deposits. Failures are silent: the saved values stay. */
export const refreshWealth = (): void => { import('./wealth/prices.ts').then(m => m?.refreshPrices()).catch(() => {}); };

/** Only when someone is signed in. Otherwise the account files are at most downloaded ahead, like other sheets, and never run. */
export const startSync = (): void => { import('./sync/engine').then(m => m?.start()).catch(() => {}); };

/** Q12: cache-busted GET of this page; 'new' if the live index.html names a different entry chunk. */
export async function probeDeploy(signal?: AbortSignal): Promise<DeployProbe> {
  try {
    const own = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src') ?? null;
    const t = AbortSignal.timeout(3000), sig = signal ? AbortSignal.any([signal, t]) : t;
    const r = await fetch(location.pathname + '?deploy-probe=' + Date.now(), { cache: 'no-store', signal: sig });
    if (!r.ok) return 'unknown';
    const live = entryOf(await r.text());
    if (!live || !own) return 'unknown';
    return live === own.replace(/^https?:\/\/[^/]+/, '') ? 'same' : 'new';
  } catch {
    return 'unknown';
  }
}

/** Keep a failed sheet chunk preload from becoming a page error (REG-9); loadSheet's rejection handles it. */
export function installPreloadGuard(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (e: Event) => {
    const err = (e as Event & { payload?: { message?: string } }).payload;
    const kind = /(Isa|Import|Money|Holding|Account|Quick|Spend)Sheet/.exec(String(err?.message ?? ''))?.[1].toLowerCase() as SheetKind | undefined;
    if (kind) reason[kind] = err;
    e.preventDefault();   // every import in this file copes with a missing part
  });
}
