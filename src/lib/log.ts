// Structured debug log (architecture §12). Opt-in: localStorage['setu-debug']==='1' (set by hand; read, never written).
// SEC-D6: fields are counts, codes, byte sizes and ms only. Never values, names, ISINs, file names or exception text.
type Field = string | number | boolean | null;

let enabled: boolean | null = null;
const on = () => {
  if (enabled === null) {
    try { enabled = typeof localStorage !== 'undefined' && localStorage.getItem('setu-debug') === '1'; } catch { enabled = false; }
  }
  return enabled;
};

export const newRunId = (): string => Math.random().toString(36).slice(2, 10);

export function log(evt: string, fields: Record<string, Field> = {}, lvl: 'info' | 'warn' = 'info'): void {
  if (!on()) return;
  console.info(JSON.stringify({ ts: new Date().toISOString(), lvl, evt, ...fields }));
}
