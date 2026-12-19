import { writable, derived, get } from 'svelte/store';
import type { AppState, Tab } from './types';

const STORAGE_KEY = 'setu-v1';
const FX_KEY = 'setu-fx';

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as AppState) : null;
    if (v && v.v === 1) return v;
  } catch {}
  return { v: 1, profile: null, checks: {}, items: [] as AppState['items'], cats: null };
}

function loadFx(): number {
  try {
    const raw = localStorage.getItem(FX_KEY);
    if (raw) {
      const { rate, at } = JSON.parse(raw) as { rate: number; at: string };
      if (rate > 0 && at === new Date().toISOString().slice(0, 10)) return rate;
    }
  } catch {}
  return 0;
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
export const fxRate = writable<number>(loadFx() || 129);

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
