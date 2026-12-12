// Port of legacy readXlsx + changes (architecture §7.3 step 2): every sheet in numeric order, sheet names from
// workbook.xml (sanitised, used as class hints), streaming byte caps, SEC-D2 caps, abortable with a yield every 1,000 rows.
// Needs DOMParser + DecompressionStream: runs in the browser (and in Node tests through jsdom).
import { sanitizeText } from '../safety.ts';
import { CellBudget, ImportFail, LIMITS } from './errors.ts';
import { inflate, unzipEntries } from './zip.ts';

export interface SheetTable { sheet: string; rows: string[][] }

const colNum = (ref: string | null) => {
  const m = /^([A-Z]+)/.exec(ref ?? '');
  let n = 0;
  if (!m) return -1;
  for (const c of m[1]) n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
};
const tick = (signal?: AbortSignal) => {
  signal?.throwIfAborted();
  return new Promise<void>(r => setTimeout(r, 0));
};

export async function readXlsx(buf: ArrayBuffer, signal?: AbortSignal): Promise<SheetTable[]> {
  signal?.throwIfAborted();
  const Z = unzipEntries(buf), budget = { left: LIMITS.totalBytes };
  const sheets = Object.keys(Z).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => +a.replace(/\D/g, '') - +b.replace(/\D/g, '')); // numeric (legacy sorted as text)
  if (!sheets.length) throw new ImportFail('unreadable');
  const P = new DOMParser(), strs: string[] = [];
  const parse = (xml: string) => {
    const d = P.parseFromString(xml, 'application/xml');
    if (d.getElementsByTagName('parsererror').length) throw new ImportFail('unreadable');
    return d;
  };
  const ss = Z['xl/sharedStrings.xml'];
  if (ss) {
    const SI = parse(await inflate(ss, budget)).getElementsByTagName('si');
    if (SI.length > LIMITS.sharedStrings) throw new ImportFail('zip-bomb', LIMITS.sharedStrings); // SEC-D2
    for (const si of Array.from(SI)) {
      strs.push(Array.from(si.getElementsByTagName('t')).map(t => t.textContent ?? '').join('').slice(0, LIMITS.cellChars));
    }
  }
  let names: string[] = [];
  const wb = Z['xl/workbook.xml'];
  if (wb) names = Array.from(parse(await inflate(wb, budget)).getElementsByTagName('sheet')).map(s => s.getAttribute('name') ?? '');
  const out: SheetTable[] = [];
  const B = new CellBudget();
  let total = 0;
  for (const [i, k] of sheets.entries()) {
    signal?.throwIfAborted();
    const sh = parse(await inflate(Z[k], budget)), rows: string[][] = [];
    for (const rw of Array.from(sh.getElementsByTagName('row'))) {
      if (++total > LIMITS.rows + 50) throw new ImportFail('too-many-rows', LIMITS.rows);
      if (total % LIMITS.yieldEvery === 0) await tick(signal); // SEC-D2: abortable, keeps the main thread responsive
      const row: string[] = [];
      let next = 0;
      for (const c of Array.from(rw.getElementsByTagName('c'))) {
        const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0];
        const ref = colNum(c.getAttribute('r')), col = ref >= 0 ? ref : next; // cells without r follow on
        next = col + 1;
        B.row(col + 1);
        const raw = t === 's' ? strs[+(v?.textContent ?? -1)] ?? ''
          : t === 'inlineStr' ? Array.from(c.getElementsByTagName('t')).map(x => x.textContent ?? '').join('')
          : v?.textContent ?? '';
        row[col] = B.cell(raw);
      }
      rows.push(Array.from(row, x => x ?? ''));
    }
    out.push({ sheet: sanitizeText(names[i] ?? '', 80) || `Sheet${i + 1}`, rows });
  }
  return out;
}
