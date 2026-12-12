// Faithful port of legacy readCsv (quoted newlines stay unsupported, as in legacy) + SEC-D2 caps.
import { CellBudget, ImportFail, LIMITS } from './errors.ts';

export function readCsv(text: string): string[][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (lines.length > LIMITS.rows + 50) throw new ImportFail('too-many-rows', LIMITS.rows);
  const B = new CellBudget();
  return lines.map(line => {
    const out: string[] = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(B.cell(cur)); cur = ''; B.row(out.length); }
      else cur += ch;
    }
    out.push(B.cell(cur));
    B.row(out.length);
    return out;
  });
}
