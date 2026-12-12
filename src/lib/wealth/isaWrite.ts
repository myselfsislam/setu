// ISA writers (ADR-005 + rev 3 addendum). LAZY: imported only by IsaSheet (ADR-006).
// All pure: they return a new Holding and never mutate the input. They throw IsaInputError only for
// input the UI should already have rejected with validateContribution / validateIsaFields.
import type { ContribKind, DatedAmount, Holding, IsaCreateInput, IsaFieldsPatch, IsaInputErrorCode, IsaWriteOpts } from '../types.ts';
import { sanitizeText } from '../safety.ts';
import { inValueBounds, validateContribution, validateIsaFields } from './isa.ts';

export class IsaInputError extends Error {
  code: IsaInputErrorCode;
  index?: number;
  constructor(code: IsaInputErrorCode, index?: number) {
    super(`isa:${code}`);
    this.name = 'IsaInputError';
    this.code = code;
    this.index = index;
  }
}

const byDate = (a: DatedAmount, b: DatedAmount) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0); // Array#sort is stable
const histAt = (h: Holding, today: string, value: number): DatedAmount[] =>
  [...(h.hist ?? []).filter(x => x[0] !== today), [today, value] as DatedAmount].sort(byDate);
const checked = (L: readonly DatedAmount[] | undefined, today: string): DatedAmount[] =>
  (L ?? []).map(([d, a], i) => {
    const e = validateContribution(d, a, today);
    if (e) throw new IsaInputError(e, i);
    return [d, a] as DatedAmount;
  }).sort(byDate);
const cap = (s: string | undefined) => sanitizeText(s, 80);
const LABEL = (t: string) => (t === 'cashisa' ? 'Cash ISA' : 'Stocks & Shares ISA');
export const defaultIsaName = (provider: string, type: string): string => (provider ? `${provider} ${LABEL(type)}` : LABEL(type));

/** ADR-005 rule 2. The ONLY create path: value as typed; paid = totalPaidIn or 0 (no heuristic from payments). */
export function createIsa(input: IsaCreateInput, today: string, newId: string): Holding {
  if (!inValueBounds(input.value)) throw new IsaInputError('value');
  const provider = cap(input.provider);
  const h: Holding = {
    id: newId,
    name: cap(input.name) || defaultIsaName(provider, input.type),
    cty: 'uk',
    type: input.type,
    value: input.value,
    paid: inValueBounds(input.totalPaidIn) ? input.totalPaidIn : 0,
    hist: [[today, input.value]],
    contrib: checked(input.contrib, today),
    isaXfer: checked(input.isaXfer, today),
  };
  if (provider) h.provider = provider;
  if (input.type === 'cashisa' && typeof input.aer === 'number' && Number.isFinite(input.aer) && input.aer >= 0 && input.aer <= 100) h.aer = input.aer;
  return h;
}

/** Shared tail of the three list writers: replace the list; move value+paid by delta only when moveValue (default true). */
function writeList(h: Holding, kind: ContribKind, L: DatedAmount[], delta: number, today: string, opts?: IsaWriteOpts): Holding {
  const out: Holding = { ...h, [kind]: L.sort(byDate) };
  if ((opts?.moveValue ?? true) && delta !== 0) {
    out.value = (+h.value || 0) + delta;
    out.paid = (+h.paid || 0) + delta;
    out.hist = histAt(h, today, out.value);
  }
  return out;
}
const entryAt = (h: Holding, kind: ContribKind, index: number): DatedAmount => {
  const L = h[kind];
  if (!Array.isArray(L) || !Number.isInteger(index) || index < 0 || index >= L.length) throw new IsaInputError('index', index);
  return L[index];
};
const guard = (d: string, amt: number, today: string) => {
  const e = validateContribution(d, amt, today);
  if (e) throw new IsaInputError(e);
};

/** Add a payment (transfer=false) or an ISA transfer in (transfer=true). Default moveValue:true = legacy ruleRecord. */
export function addContribution(h: Holding, d: string, amt: number, transfer: boolean, today: string, opts?: IsaWriteOpts): Holding {
  guard(d, amt, today);
  const kind: ContribKind = transfer ? 'isaXfer' : 'contrib';
  return writeList(h, kind, [...(h[kind] ?? []), [d, amt]], amt, today, opts);
}
/** index = position in the STORED array h[kind] (legacy appends unsorted), never a sorted-view index. */
export function editContribution(h: Holding, kind: ContribKind, index: number, next: DatedAmount, today: string, opts?: IsaWriteOpts): Holding {
  const old = entryAt(h, kind, index);
  guard(next[0], next[1], today);
  const L = [...h[kind]!];
  L[index] = [next[0], next[1]];
  return writeList(h, kind, L, next[1] - (+old[1] || 0), today, opts);
}
export function removeContribution(h: Holding, kind: ContribKind, index: number, today: string, opts?: IsaWriteOpts): Holding {
  const old = entryAt(h, kind, index);
  return writeList(h, kind, h[kind]!.filter((_, i) => i !== index), -(+old[1] || 0), today, opts);
}

/** Q11 (ADR-005 addendum rule 6). Scalar edits of an existing ISA. Never touches contrib/isaXfer/tx.
 *  A value change sets hist [today, value], replacing today's point; the same value adds nothing. */
export function setIsaFields(h: Holding, p: IsaFieldsPatch, today: string): Holding {
  const e = validateIsaFields(p);
  if (e) throw new IsaInputError(e);
  const out: Holding = { ...h };
  if (p.value !== undefined && p.value !== (+h.value || 0)) {
    out.value = p.value;
    out.hist = histAt(h, today, p.value);
  }
  if (p.totalPaidIn !== undefined) out.paid = p.totalPaidIn ?? 0;
  if (p.aer !== undefined && h.type === 'cashisa') {
    if (p.aer === null) delete out.aer;
    else out.aer = p.aer;
  }
  if (p.provider !== undefined) {
    const prov = cap(p.provider);
    if (prov) out.provider = prov;
    else delete out.provider;
    // Q4: the display name follows the provider only while it is still the default name.
    if (p.name === undefined && h.name === defaultIsaName(h.provider ?? '', h.type)) out.name = defaultIsaName(prov, h.type);
  }
  if (p.name !== undefined) out.name = cap(p.name) || defaultIsaName(out.provider ?? '', h.type);
  return out;
}

/** Q11: the "Transfer from another ISA" checkbox on an existing row. Moves one stored tuple between lists.
 *  value, paid and hist never move (both lists are already inside the balance); only the allowance changes. */
export function setContributionKind(h: Holding, from: ContribKind, index: number, to: ContribKind): Holding {
  const e = entryAt(h, from, index);
  if (from === to) return { ...h };
  return {
    ...h,
    [from]: h[from]!.filter((_, i) => i !== index),
    [to]: [...(h[to] ?? []), [e[0], e[1]] as DatedAmount].sort(byDate),
  };
}
