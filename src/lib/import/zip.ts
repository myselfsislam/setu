// Minimal zip reader for xlsx (port of legacy unzip) with SEC-D2 / SEC-4 byte caps.
// Inflated bytes are counted while streaming, so a lying header cannot bypass the caps.
import { ImportFail, LIMITS } from './errors.ts';

export interface ZipEntry { m: number; usz: number; data: Uint8Array }

export function unzipEntries(buf: ArrayBuffer): Record<string, ZipEntry> {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66_000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ImportFail('unreadable');
  const n = dv.getUint16(eocd + 10, true);
  if (n > LIMITS.zipEntries) throw new ImportFail('zip-bomb', LIMITS.zipEntries); // SEC-D2, before any inflate
  const out: Record<string, ZipEntry> = Object.create(null), td = new TextDecoder();
  let off = dv.getUint32(eocd + 16, true);
  try {
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const m = dv.getUint16(off + 10, true), csz = dv.getUint32(off + 20, true), usz = dv.getUint32(off + 24, true);
      const nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lo = dv.getUint32(off + 42, true);
      const name = td.decode(u8.subarray(off + 46, off + 46 + nl));
      const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      out[name] = { m, usz, data: u8.subarray(ds, ds + csz) };
      off += 46 + nl + el + cl;
    }
  } catch (e) {
    if (e instanceof RangeError) throw new ImportFail('unreadable'); // truncated / corrupt directory
    throw e;
  }
  return out;
}

/** SEC-D2: never hand a DOCTYPE (entities, XXE, billion laughs) to DOMParser; engines differ. */
export const noDoctype = (xml: string): string => {
  if (/<!DOCTYPE/i.test(xml)) throw new ImportFail('unreadable');
  return xml;
};

export async function inflate(e: ZipEntry, budget: { left: number }): Promise<string> {
  if (e.usz > LIMITS.entryBytes || e.usz > budget.left) throw new ImportFail('zip-bomb', LIMITS.totalBytes);
  if (e.m === 0) {
    if (e.data.byteLength > LIMITS.entryBytes || e.data.byteLength > budget.left) throw new ImportFail('zip-bomb', LIMITS.totalBytes);
    budget.left -= e.data.byteLength;
    return noDoctype(new TextDecoder().decode(e.data));
  }
  if (e.m !== 8 || typeof DecompressionStream === 'undefined') throw new ImportFail('xlsx-unsupported-browser');
  const reader = new Blob([e.data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength; // never trust the header's size: count real bytes
      if (n > LIMITS.entryBytes || n > budget.left) {
        await reader.cancel().catch(() => {});
        throw new ImportFail('zip-bomb', LIMITS.totalBytes);
      }
      parts.push(value);
    }
  } catch (err) {
    if (err instanceof ImportFail) throw err;
    throw new ImportFail('unreadable'); // corrupt deflate stream
  }
  budget.left -= n;
  return noDoctype(new TextDecoder().decode(await new Blob(parts as BlobPart[]).arrayBuffer()));
}
