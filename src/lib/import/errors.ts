// Import error type and hard caps (architecture §2, §7.3; SEC-D2). The UI shows codes and counts only, never cell text.
import type { ImportErrorCode } from '../types.ts';

export class ImportFail extends Error {
  code: ImportErrorCode;
  limit?: number;
  constructor(code: ImportErrorCode, limit?: number) {
    super(code);
    this.name = 'ImportFail';
    this.code = code;
    this.limit = limit;
  }
}

export const LIMITS = Object.freeze({
  fileBytes: 10 * 1024 * 1024, entryBytes: 20 * 1024 * 1024, totalBytes: 50 * 1024 * 1024, rows: 20_000,
  zipEntries: 1_000, columns: 128, cells: 2_000_000, cellChars: 1_024, sharedStrings: 200_000, yieldEvery: 1_000,
});

/** SEC-D2: one cell budget shared by the readers. Cells are cut BEFORE any regex, alias match or number parse. */
export class CellBudget {
  n = 0;
  cell(s: string): string {
    if (++this.n > LIMITS.cells) throw new ImportFail('too-many-cells', LIMITS.cells);
    return s.length > LIMITS.cellChars ? s.slice(0, LIMITS.cellChars) : s;
  }
  row(width: number): void {
    if (width > LIMITS.columns) throw new ImportFail('too-many-cells', LIMITS.columns);
  }
}
