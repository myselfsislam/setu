import type { AppState, SpendItem } from './types';

export interface Category {
  k: string;
  label: string;
  budget: number;
  color: string;
  icon: string; // SVG path(s)
}

// SVG paths — same visual as the legacy GL object
const GL: Record<string, string> = {
  basket: '<path d="M4 10h16l-1.5 9h-13z"/><path d="M8 10l3-5M16 10l-3-5"/>',
  bus:    '<rect x="5" y="3.5" width="14" height="14" rx="3"/><path d="M5 11h14M8 21v-3M16 21v-3"/>',
  fork:   '<path d="M7 3v8a2 2 0 0 0 4 0V3M9 11v10M16 3c-2 1-2.5 4-2.5 7h2.5v11"/>',
  bag:    '<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  dots:   '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  chart:  '<path d="M4 19h16"/><path d="M6 15l4-4 3 3 6-7"/><path d="M15 7h4v4"/>',
};

const CATC: Record<string, [string, string]> = {
  groceries: ['var(--mint)',     'basket'],
  transport: ['var(--indigo)',   'bus'],
  eating:    ['var(--rani)',     'fork'],
  shopping:  ['var(--marigold)', 'bag'],
  other:     ['var(--teal)',     'dots'],
  invest:    ['#0C7F60',         'chart'],
};

const DEFAULT_EVERYDAY = 600;
const DEFAULT_SPLITS: [string, string, number][] = [
  ['groceries', 'Groceries', 0.4],
  ['transport', 'Transport', 0.2],
  ['eating',    'Eating out', 0.15],
  ['shopping',  'Shopping',  0.15],
  ['other',     'Other',     0.1],
];

export function cats(state: AppState): Category[] {
  if (!state.cats) {
    const everyday = Number(state.profile?.everyday) || DEFAULT_EVERYDAY;
    return DEFAULT_SPLITS.map(([k, label, pct]) => ({
      k, label,
      budget: Math.round(everyday * pct),
      color: CATC[k][0],
      icon: GL[CATC[k][1]],
    }));
  }
  return (state.cats as unknown as Array<{ k: string; label: string; budget: number }>).map(c => ({
    k: c.k, label: c.label, budget: c.budget,
    color: CATC[c.k]?.[0] ?? 'var(--teal)',
    icon:  GL[CATC[c.k]?.[1] ?? 'dots'],
  }));
}

/** Every category an entry can have: the budget ones, and investments, which have no budget and never count as spending. */
export const allCats = (state: AppState): Category[] =>
  [...cats(state), { k: 'invest', label: 'Investments', budget: 0, color: catColor('invest'), icon: catIcon('invest') }];

/** A new monthly total keeps each category's share, as in the old app. Until a category is changed there is nothing to rescale. */
export function scaleBudgets(s: AppState, total: number): void {
  const C = s.cats as unknown as { budget: number }[] | null;
  if (!C?.length) return;
  const was = C.reduce((t, c) => t + (+c.budget || 0), 0);
  let left = Math.max(0, Math.round(total)); const all = left;
  C.forEach((c, i) => { c.budget = i === C.length - 1 && was ? left : Math.round(was ? (+c.budget || 0) * all / was : all * (DEFAULT_SPLITS[i]?.[2] ?? 0)); left = Math.max(0, left - c.budget); });
}

export function catColor(k: string): string {
  return CATC[k]?.[0] ?? 'var(--teal)';
}

export function catIcon(k: string): string {
  return GL[CATC[k]?.[1] ?? 'dots'] ?? GL['dots'];
}

export function isInv(item: { cat?: string }): boolean {
  return item.cat === 'invest';
}

export const newestFirst = (xs: SpendItem[]): SpendItem[] =>
  [...xs].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created ?? 0) - (a.created ?? 0)));
