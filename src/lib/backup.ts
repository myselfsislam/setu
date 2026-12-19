import type { AppState } from './types';

// Same format as the legacy app: the whole setu-v1 state as JSON.
const STORAGE_KEY = 'setu-v1';
const BEFORE_KEY = 'setu-v1-before-restore';
export const RESTORED_FLAG = 'setu-restored';

/** Parse backup text (file or pasted). Throws if it isn't a Setu backup. */
export function parseBackup(text: string): AppState {
  const o = JSON.parse(text.replace(/^﻿/, '').trim());
  if (!o || typeof o !== 'object' || o.v !== 1 || !o.profile) throw new Error('not a Setu backup');
  return o as AppState;
}

/** True when the device already holds data worth warning about before replacing. */
export function hasData(s: AppState): boolean {
  return !!(s.profile || s.items?.length || s.holdings?.length);
}

/** Summary of what a backup contains, for the confirmation step. */
export function describe(s: AppState): string {
  const n = s.items?.length ?? 0, h = s.holdings?.length ?? 0;
  const what = `${n} spending entr${n === 1 ? 'y' : 'ies'} and ${h} investment${h === 1 ? '' : 's'}`;
  return s.profile?.name ? `${s.profile.name}’s data: ${what}` : `It has ${what}`;
}

/**
 * Replace this device's data with the backup. The current data is kept under
 * setu-v1-before-restore so a mistaken restore can be undone, then the page
 * reloads so every view reads the restored data.
 */
export function restore(next: AppState): void {
  const cur = localStorage.getItem(STORAGE_KEY);
  if (cur) localStorage.setItem(BEFORE_KEY, cur);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  try { sessionStorage.setItem(RESTORED_FLAG, '1'); } catch {}
  location.reload();
}

/** Hand the user a file. Returns false if downloads aren't available. */
export function saveFile(name: string, text: string, type: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/** Download the state as setu-backup-YYYY-MM-DD.json. Returns false if downloads aren't available. */
export const download = (s: AppState): boolean =>
  saveFile(`setu-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(s), 'application/json');
