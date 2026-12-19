import { writable, derived, get } from 'svelte/store';
import type { AppState, Tab } from './types';
import { upgrade } from './finance';

const STORAGE_KEY = 'setu-v1';
const FX_KEY = 'setu-fx';

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as AppState) : null;
    if (v && v.v === 1) {
      if (!Array.isArray(v.items)) v.items = [];
      if (upgrade(v)) localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
      return v;
    }
  } catch {}
  return { v: 1, profile: null, checks: {}, items: [] as AppState['items'], cats: null };
}

/** The newest rate saved on this device, by this app or the old one. Today's replaces it as soon as it arrives. */
function loadFx(s: AppState): number {
  let mine: { rate?: number; at?: string } = {};
  try { mine = JSON.parse(localStorage.getItem(FX_KEY) ?? '{}') ?? {}; } catch {}
  const saved = [mine, s.fxRate ?? {}].filter(x => +(x.rate ?? 0) > 0).sort((a, b) => ((a.at ?? '') < (b.at ?? '') ? 1 : -1));
  return +(saved[0]?.rate ?? 0) || +(s.profile?.fx ?? 0) || 129;
}

// Core state store — wraps localStorage
function createAppStore() {
  const { subscribe, update, set } = writable<AppState>(loadState());

  function persist(s: AppState) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch {}
  }

  return {
    subscribe,
    // Mutable patch — mutates state in-place (use for simple field sets)
    patch(fn: (s: AppState) => void) {
      update(s => { fn(s); persist(s); return s; });
    },
    // Immutable update — returns new state (use in Spend/Sheet components)
    update(fn: (s: AppState) => AppState) {
      update(s => { const next = fn(s); persist(next); return next; });
    },
    reload() {
      set(loadState());
    },
  };
}

export const appState = createAppStore();

// FX rate store — fetches live rate, falls back to profile cache
export const fxRate = writable<number>(loadFx(get(appState)));

export async function refreshFx(): Promise<void> {
  try {
    const r = await fetch('https://api.frankfurter.dev/v1/latest?base=GBP&symbols=INR');
    if (!r.ok) return;
    const j = await r.json() as { rates: { INR: number } };
    const rate = j.rates.INR;
    if (rate > 0) {
      fxRate.set(rate);
      localStorage.setItem(FX_KEY, JSON.stringify({ rate, at: new Date().toISOString().slice(0, 10) }));
    }
  } catch {}
}

// Active tab
export const activeTab = writable<Tab>('home');

// View month (null = current)
export const viewMonth = writable<string | null>(null);

// Dismissed nudge IDs — stored in appState.dismissedNudges
export const dismissedNudges = derived(appState, $s => new Set($s.dismissedNudges ?? []));

export function dismissNudge(id: string) {
  appState.patch(s => {
    s.dismissedNudges = [...(s.dismissedNudges ?? []), id];
  });
}

/** True when the full (legacy) app has sync turned on here. Checks that the key exists; never reads its value (a session). */
export function syncEnabled(): boolean {
  try { return Object.keys(localStorage).includes('setu-sync'); } catch { return false; }
}
