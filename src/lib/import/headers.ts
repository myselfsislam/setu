// Header-alias detection and row rules (architecture §7.3 steps 3-5). Pure.
// SEC-D3: header text is never used as an object key; the map is keyed by OUR column literals and holds indexes.
// SEC-D4: name/sym/sheet pass through sanitizeText. SEC-D5: out-of-bounds numbers are skipped as bad-number, never clamped.
// ASSUMPTION (ADR-001): INDmoney's exact export headers are unverified until the owner's redacted sample arrives.
import type { AssetClass, ImportFormat, ImportRow, ParseResult, SkippedRow } from '../types.ts';
import { BOUNDS, sanitizeText } from '../safety.ts';
import { ImportFail } from './errors.ts';
import type { SheetTable } from './xlsx.ts';

export const SETU_HEADER = ['asset_class', 'name', 'isin', 'symbol', 'units', 'invested', 'current_value', 'currency', 'as_of'] as const;
export const AC_CODES: readonly AssetClass[] = ['in_stock', 'in_mf', 'us_stock', 'in_other'];

type Col = 'isin' | 'sym' | 'name' | 'units' | 'invested' | 'value' | 'valueUsd' | 'investedUsd' | 'ac' | 'ccy' | 'asOf';
type ColMap = { [K in Col]?: number };

const ALIASES: readonly [Col, RegExp, RegExp?][] = [
  ['isin', /\bisin\b/],
  ['sym', /^(symbol|ticker|stock symbol|nse symbol|trading symbol|scrip( code)?)$/],
  ['ac', /^(asset[ _]?(class|type)?|category|product|segment|instrument type)$/],
  ['ccy', /^(currency|ccy)$/],
  ['asOf', /^(as[ _]?of|as on|valuation date|statement date)$/],
  ['units', /\b(qty|quantity|units|no\.? of shares|shares held)\b/],
  ['investedUsd', /(invested|investment|cost|buy value|purchase)/, /(\$|usd)/],
  ['valueUsd', /(current|market|present)[ _]?value|valuation|^value/, /(\$|usd)/],
  ['invested', /(invested|investment|cost|buy value|purchase value|amount)/],
  ['value', /(current|market|present)[ _]?value|valuation|current amount|^value\b/],
  ['name', /(stock|security|scheme|fund|company|instrument|asset)?[ _]?name$|^(stock|scheme|fund|security|company|instrument|holding)$/],
];

export function mapHeader(r: readonly string[]): ColMap | null {
  const cells = r.map(x => String(x ?? '').trim().toLowerCase()), map: ColMap = {};
  cells.forEach((c, i) => {
    if (!c || /folio/.test(c)) return;
    for (const [col, re, must] of ALIASES) {
      if (map[col] !== undefined) continue;
      if (re.test(c) && (!must || must.test(c))
        && !(col === 'invested' && /current|market/.test(c))
        && !(col === 'value' && /invest|buy|purchase|cost/.test(c))) { map[col] = i; break; }
    }
  });
  const id = map.isin ?? map.sym ?? map.name, val = map.value ?? map.valueUsd ?? map.units;
  return id !== undefined && val !== undefined ? map : null;
}

/** Strips ₹ $ £ , and whitespace; (x) means -x (which then fails the bounds). NaN for blank, '-' or junk. */
export const num = (v: unknown): number => {
  const s = String(v ?? '').trim().replace(/[₹$£,\s]/g, '');
  if (!s || s === '-') return NaN;
  const neg = /^\(.*\)$/.test(s), x = Number(s.replace(/[()]/g, ''));
  return Number.isFinite(x) ? (neg ? -x : x) : NaN;
};

const MON: Readonly<Record<string, string>> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
/** yyyy-mm-dd, dd-mm-yyyy (also / and .), dd Mon yyyy. */
export function findDate(s: string): string | null {
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{4})/.exec(s);
  const mon = m ? MON[m[2].toLowerCase()] : undefined;
  if (m && mon) return `${m[3]}-${mon}-${m[1].padStart(2, '0')}`;
  return null;
}

/** Explicit class column > ISIN prefix > sheet/title hint > USD-only > in_other. Never drops a row for its class. */
export function classify(acText: string, isin: string, sheetHint: string, usd: boolean): AssetClass {
  const t = acText.toLowerCase();
  if ((AC_CODES as readonly string[]).includes(t)) return t as AssetClass;
  if (t) {
    if (/mutual|\bmf\b|fund/.test(t)) return 'in_mf';
    if (/\bus\b|global|international|nasdaq|nyse/.test(t)) return 'us_stock';
    if (/stock|equity|share/.test(t)) return 'in_stock';
  }
  if (/^INF/.test(isin)) return 'in_mf';
  if (/^INE/.test(isin)) return 'in_stock';
  if (/^US/.test(isin)) return 'us_stock';
  const sh = sheetHint.toLowerCase();
  if (/us stock|global/.test(sh)) return 'us_stock';
  if (/mutual|\bmf\b/.test(sh)) return 'in_mf';
  if (/indstock|stock|equity|demat/.test(sh)) return 'in_stock';
  return usd ? 'us_stock' : 'in_other';
}

export function toImportRows(tables: readonly SheetTable[], format: ImportFormat): ParseResult {
  const rows: ImportRow[] = [], skipped: SkippedRow[] = [];
  let asOf: string | null = null, anyHeader = false, setu = false;
  for (const tb of tables) {
    let hi = -1, H: ColMap | null = null;
    for (let i = 0; i < Math.min(tb.rows.length, 60); i++) {
      const s = tb.rows[i].join(' ');
      if (!asOf && /as (on|of)|statement date|report date/i.test(s)) asOf = findDate(s);
      H = mapHeader(tb.rows[i]);
      if (H) {
        hi = i;
        setu = SETU_HEADER.every((h, k) => tb.rows[i][k]?.trim().toLowerCase() === h);
        break;
      }
    }
    if (!H) continue;
    anyHeader = true;
    const titleHint = tb.sheet + ' ' + tb.rows.slice(0, hi).map(r => r.join(' ')).join(' ');
    for (let j = hi + 1; j < tb.rows.length; j++) {
      const R = tb.rows[j], line = j + 1;
      const cell = (c?: number) => (c === undefined ? '' : String(R[c] ?? '').trim());
      if (R.every(x => !String(x ?? '').trim())) continue;
      const name = sanitizeText(cell(H.name)), isin = cell(H.isin).toUpperCase(), sym = sanitizeText(cell(H.sym), 32).toUpperCase();
      const label = sanitizeText(name || isin || sym || `row ${line}`);
      if (/^(grand )?(sub ?)?total\b/i.test(name || cell(0))) { skipped.push({ line, reason: 'total-row', label }); continue; }
      const validIsin = /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin) ? isin : '';
      if (!validIsin && !sym && !name) { skipped.push({ line, reason: 'no-identifier', label }); continue; }
      const ccyCol = cell(H.ccy).toUpperCase();
      const inrV = num(cell(H.value)), usdV = num(cell(H.valueUsd));
      const useUsd = (!Number.isFinite(inrV) && Number.isFinite(usdV)) || (ccyCol === 'USD' && Number.isFinite(inrV) && H.valueUsd === undefined);
      const value = useUsd ? (Number.isFinite(usdV) ? usdV : inrV) : inrV;
      const invRaw = useUsd ? num(cell(H.investedUsd ?? H.invested)) : num(cell(H.invested));
      const units = H.units === undefined ? undefined : num(cell(H.units));
      if (units !== undefined && Number.isFinite(units) && units <= 0) { skipped.push({ line, reason: 'zero-units', label }); continue; }
      // A non-blank value cell that isn't a finite number is bad-number. Only a BLANK value ('' or '-') falls back to invested.
      const valText = useUsd && H.valueUsd !== undefined ? cell(H.valueUsd) : cell(H.value);
      const blank = !valText || valText === '-';
      if (!blank && !Number.isFinite(value)) { skipped.push({ line, reason: 'bad-number', label }); continue; }
      const v = Number.isFinite(value) ? value : invRaw;
      if (!Number.isFinite(v)) { skipped.push({ line, reason: blank ? 'no-value' : 'bad-number', label }); continue; }
      const oob = (x: number) => Number.isFinite(x) && (x < 0 || x > BOUNDS.valueMax);
      if (oob(v) || oob(invRaw) || (units !== undefined && Number.isFinite(units) && units > BOUNDS.unitsMax)) {
        skipped.push({ line, reason: 'bad-number', label }); continue;
      }
      const acText = cell(H.ac);
      if (setu && acText && !(AC_CODES as readonly string[]).includes(acText.toLowerCase())) { skipped.push({ line, reason: 'unknown-class', label }); continue; }
      rows.push({
        provider: 'indmoney',
        ac: classify(acText, validIsin, titleHint, useUsd),
        name: sanitizeText(name || sym || validIsin),
        isin: validIsin || undefined,
        sym: sym || undefined,
        units: units !== undefined && Number.isFinite(units) ? units : undefined,
        ccy: useUsd ? 'USD' : 'INR',
        value: v,
        invested: Number.isFinite(invRaw) ? invRaw : undefined,
        asOf: findDate(cell(H.asOf)) ?? null,
        line,
        sheet: tb.sheet,
      });
    }
  }
  if (!anyHeader) throw new ImportFail('no-headers');
  const classes = [...new Set(rows.map(r => r.ac))];
  return { format: setu ? 'setu-csv' : format, rows, skipped, asOf, classes };
}
