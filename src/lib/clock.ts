import { readable } from 'svelte/store';
import { isoDay } from './daily';

/** Today's local date. Moves on at midnight and when the app is reopened, so an installed app never shows yesterday. */
export const today = readable(isoDay(new Date()), set => {
  const tick = () => set(isoDay(new Date()));
  const t = setInterval(tick, 60_000);
  document.addEventListener('visibilitychange', tick);
  return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
});
