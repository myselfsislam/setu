// Import facade. LAZY chunk only: reached through `import('$lib/import')` from the lazy ImportSheet (ADR-006).
// readStatement gate (architecture §7.3 step 1): size, then type by MAGIC BYTES (PK\x03\x04 = zip), not by extension.
import type { ParseResult } from '../types.ts';
import { ImportFail, LIMITS } from './errors.ts';
import { readCsv } from './csv.ts';
import { readXlsx } from './xlsx.ts';
import { toImportRows } from './headers.ts';

export { ImportFail, LIMITS } from './errors.ts';
export { readCsv } from './csv.ts';
export { readXlsx } from './xlsx.ts';
export { toImportRows, findDate } from './headers.ts';
export { planImport, xidOf } from './plan.ts';
export { applyImport } from './apply.ts';
export { resolveLegacyMfIsins } from './overlap.ts';
export { templateCsv } from './template.ts';

/** Minimal File-like shape so tests can pass a Blob. */
export interface StatementFile { name: string; type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }

const isZip = (u8: Uint8Array) => u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x03 && u8[3] === 0x04;
const looksText = (f: StatementFile) => /\.csv$/i.test(f.name) || /^text\//.test(f.type) || f.type === 'application/csv';

/** Rejects with ImportFail { code, limit? } or AbortError (Cancel; not an error state). */
export async function readStatement(file: StatementFile, signal?: AbortSignal): Promise<ParseResult> {
  signal?.throwIfAborted();
  if (!file || file.size === 0) throw new ImportFail('empty');
  if (file.size > LIMITS.fileBytes) throw new ImportFail('too-large', LIMITS.fileBytes);
  const buf = await file.arrayBuffer();
  signal?.throwIfAborted();
  const u8 = new Uint8Array(buf);
  if (isZip(u8)) return toImportRows(await readXlsx(buf, signal), 'xlsx');
  if (!looksText(file)) throw new ImportFail('unsupported-type');
  const text = new TextDecoder('utf-8', { fatal: false }).decode(u8);
  if (text.includes('\u0000')) throw new ImportFail('unsupported-type'); // binary pretending to be CSV
  return toImportRows([{ sheet: 'csv', rows: readCsv(text) }], 'csv');
}
