// The one-at-a-time suggestion on Home. Takes the month's figures from daily.ts, so a nudge never disagrees with Home.
import { commitments, type Balance } from './daily.ts';
import type { AppState, Nudge } from './types.ts';

export function computeNudges(s: AppState, B: Balance, fx: number): Nudge[] {
  const p = s.profile, out: Nudge[] = [];
  if (!p) return out;
  const seen = s.dismissedNudges ?? [];
  const add = (id: string, tone: Nudge['tone'], icon: string, title: string, body: string, cta = 'See plan', action = 'tab:plan') => {
    if (!seen.includes(id)) out.push({ id, tone, icon, title, body, cta, action } as Nudge);
  };

  // Emergency fund: yearly and quarterly bills are spread out
  const bills = commitments(p).filter(c => c.src !== 'in').reduce((t, c) => t + (c.cur === 'inr' ? c.amt / fx : c.amt) / c.every, 0);
  const costs = bills + B.spent, months = p.efMonths ?? 4, savings = +(p.inBalance ?? 0) / fx;
  if (savings < months * costs * 0.8) add('ef', 'indigo', 'shield',
    savings > 0 ? `Savings cover ${Math.round(savings / Math.max(1, costs))} months` : 'No emergency savings yet',
    `Aim for ${months} months of costs. That’s about £${Math.round(months * costs).toLocaleString('en-GB')}.`);

  if (+(p.cardBal ?? 0) > 0) add('card', 'rani', 'card', 'Pay off the credit card first',
    'Card interest in India can be 36–45% a year. Clearing it saves you the most money.');

  const share = B.salary > 0 ? +(p.rent ?? 0) / B.salary : 0;
  if (share > 0.4) add('rent', 'marigold', 'home', `Rent is ${Math.round(share * 100)}% of your pay`,
    'A common aim is about a third of your pay. Worth checking before your next renewal.', 'Review setup', 'tab:settings');
  return out;
}
