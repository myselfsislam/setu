// Test-only in-memory zip/xlsx writer (replaces the spike's gen_fixtures.py; nothing large is committed).
import { deflateRawSync } from 'node:zlib';

export interface Entry { name: string; data: string | Buffer; store?: boolean; lieUsz?: number }

export function zip(entries: Entry[]): ArrayBuffer {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let off = 0;
  for (const e of entries) {
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const comp = e.store ? raw : deflateRawSync(raw);
    const name = Buffer.from(e.name, 'utf8'), usz = e.lieUsz ?? raw.length, m = e.store ? 0 : 8;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(m, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(usz, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(m, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(usz, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, comp);
    centrals.push(ch, name);
    off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
  const b = Buffer.concat([...locals, cd, eocd]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const colRef = (j: number) => { let s = ''; for (let n = j + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
export function sheetXml(rows: (string | number | null)[][]): string {
  const out = rows.map((r, i) => `<row r="${i + 1}">` + r.map((v, j) => {
    if (v === null) return '';
    const ref = colRef(j) + (i + 1);
    return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
  }).join('') + '</row>');
  return '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + out.join('') + '</sheetData></worksheet>';
}
export const workbookXml = (names: string[]) =>
  '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets>'
  + names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}"/>`).join('') + '</sheets></workbook>';
export const xlsx = (sheets: { name: string; rows: (string | number | null)[][] }[]) => zip([
  { name: '[Content_Types].xml', data: '<Types/>' },
  { name: 'xl/workbook.xml', data: workbookXml(sheets.map(s => esc(s.name))) },
  ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) })),
]);
