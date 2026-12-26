// Core state shape — mirrors the existing setu-v1 localStorage format
export interface Profile {
  name?: string;
  salary?: number;        // gross annual, GBP
  pension?: number | string; // pct or amount
  scot?: boolean;
  payday?: number;        // 1–31
  rent?: number;          // GBP/month
  ukCosts?: number;       // other monthly UK costs
  india?: number;         // monthly INR commitments total
  inBalance?: number;     // current Indian account balance (INR)
  inBalAt?: string;       // the day it was entered
  fx?: number;            // cached GBP/INR rate
  efMonths?: number;      // emergency fund target in months
  cardBal?: number;       // Indian credit card balance (INR)
  emi?: number;
  sip?: number;
  indiaOther?: number;
  goalHome?: { amount?: number; year?: number; pct?: number };
  goalRetire?: { amount?: number; year?: number };
  ukDebts?: UKDebt[];
  bills?: number;         // UK bills as one monthly total (older set-ups)
  plBal?: number;
  rentFrom?: string;      // YYYY-MM
  debts?: Record<string, { name?: string; bal?: number; emi?: number; src?: 'uk' | 'in'; day?: number; from?: string }>;
  indiaItems?: IndiaItem[];
  ukItems?: UKItem[];
  autoPaid?: boolean;
  rentDay?: number;    // day of month rent is due
  everyday?: number;   // monthly spending budget GBP
  moved?: string;      // ISO date moved to UK
  startDate?: string;  // legacy: tracking start date (read by Spend.svelte)
}

export interface UKDebt {
  id: string;
  type: 'card' | 'loan' | 'car' | 'overdraft' | 'bnpl' | 'student' | 'other';
  name?: string;
  bal?: number;
  pay?: number;   // monthly payment GBP
  day?: number;   // due day
  rate?: number;  // APR %
}

export interface IndiaItem {
  id: string;
  name: string;
  amt: number;    // INR
  kind: string;
  src?: 'uk' | 'in';  // missing = paid from UK pay
  day?: number;
  from?: string;  // YYYY-MM
}

export interface UKItem {
  id: string;
  name: string;
  amt: number;    // GBP
  kind?: string;
  every: 1 | 3 | 6 | 12;  // months between payments
  from?: string;
  day?: number;
}

export interface SpendItem {
  id: string;
  date: string;   // YYYY-MM-DD
  cat: string;
  amt: number;
  note?: string;
  created?: number;
  rid?: string;   // logged from this repeating cost
  isa?: string;   // cat 'invest': the holding it was paid into (wealth/isaLink.ts keeps the two in step)
}

export interface MonthData {
  salary?: number;  // actual salary received that month
  carry?: number;   // carried from previous month
  paidOn?: string;  // the day salary really arrived (YYYY-MM-DD); the month starts then
}

/** Other money in (refund, transfer, bonus), recorded in the legacy app. */
export interface Credit { id: string; date: string; amt: number; type?: string; note?: string; created?: number }

/** A regular payment (lib/daily.ts). src 'in' = paid from the Indian account, so it never touches the UK balance. */
export interface Commitment {
  key: string; name: string; amt: number; cur: 'gbp' | 'inr'; day: number; every: number; from: string; grp: Cty; src: Cty;
}

export interface BillPayment {
  st: string;     // 'paid' or 'unpaid'
  amt?: number;   // what was really paid, in the bill's currency
}

export interface AutopilotRec {
  id: string;
  name: string;
  amt: number;
  day: number;
  cat: string;
  currency: 'gbp' | 'inr';
}

export interface AppState {
  v: 1;
  profile: Profile | null;
  checks: Record<string, boolean>;
  items: SpendItem[];
  cats: null | Record<string, number>;   // category budgets override
  pay?: Record<string, Record<string, BillPayment>>;   // month → bill key → what the person marked
  months?: Record<string, MonthData>;
  bankAdj?: Record<string, number>;
  skip?: Record<string, Record<string, unknown>>;   // month → bills not counted in it
  credits?: Credit[];
  recur?: { id: string; name?: string; amt: number; day?: number }[];   // retired: upgrade() turns them into bills
  startDate?: string;
  fxRate?: { rate?: number; at?: string };   // last exchange rate the old app fetched
  dismissedDupes?: string[];
  dismissedNudges?: string[];
  installSeen?: boolean;
  ilr?: { from?: string; years?: number; trips?: Trip[] };
  holdings?: Holding[];    // recorded investments (shared with the legacy app)
  split?: SplitPlan;       // monthly investment split planner
  ap?: AutopilotRec[];     // autopilot records
  px?: Record<string, PxSeries>;       // saved prices, by 'mf:code', 'etf:symbol' or 'stk:symbol'
  etfList?: [string, string][];
  etfAt?: number;
  transfers?: Transfer[];
  lock?: boolean;
  restoredAt?: number;     // ms timestamp of the last restore, while its undo copy is kept
  lastBackup?: number;     // ms timestamp of last backup download
  remind?: boolean;
}

// Legacy ILR trip shape: out = day left the UK, back = day returned (open if absent)
export interface Trip {
  id?: string;
  out: string;   // YYYY-MM-DD
  back?: string;
  note?: string;
}

// Recorded investment. value/paid are in INR when cty === 'in', GBP when 'uk'.
// Live-priced holdings (src mf/etf/stk) have value refreshed by the legacy app.
// ADR-002: every field added this cycle is OPTIONAL; setu-v1 stays at v:1 with no new top-level keys.
export type Cty = 'in' | 'uk';
export type AssetClass = 'in_stock' | 'in_mf' | 'us_stock' | 'in_other';
/** [YYYY-MM-DD, amount in the holding's currency]. Same tuple shape the legacy app writes to `contrib`. */
export type DatedAmount = [string, number];
/** Legacy purchase record on live-linked holdings (src mf/etf/stk). Read-only for Svelte. */
export interface LegacyTx { id?: string; d: string; amt: number; units?: number; px?: number; ap?: 1; xtra?: 1; sip?: 1 }
/** Saved prices for one fund or share: at = when fetched (ms), d1 = % change on the last day. */
export interface PxSeries { at: number; name: string; cur: string; pts: DatedAmount[]; d1?: number | null }
export interface UsdOrigin { value: number; paid: number; rate: number; at: string }

export interface Holding {
  id: string;
  name: string;
  cty: Cty;
  type: string;            // uk: isa | cashisa | pension | sipp | savings | pb | shares | other ; in: mf | epf | ppf | fd | shares | nps | gold | other
  value: number;           // INR when cty==='in', GBP when 'uk'
  paid: number;            // same currency as value
  hist?: DatedAmount[];
  src?: string;            // legacy live-linked: 'mf' | 'etf' | 'stk'. NEW: 'indmoney' (never live-linked by legacy)
  goal?: string;
  // already written by legacy; typed now, semantics unchanged
  isin?: string;
  code?: string;
  rate?: number | '';      // imported rows set 0 so legacy never compounds them
  contrib?: DatedAmount[]; // ISA allowance counts these (both apps)
  tx?: LegacyTx[];
  sip?: { amt: number; day: number; start: string } | null;   // live-priced: bought every month
  hold?: { d: string; value?: number; units?: number; paid?: number; known?: boolean };   // owned before tracking began
  prehist?: DatedAmount[];
  // NEW this cycle (ADR-002)
  provider?: string;
  aer?: number;            // Cash ISA AER %, display only (never written to `rate`)
  isaXfer?: DatedAmount[]; // ISA-to-ISA transfers in: in the return basis, NOT in the allowance
  ac?: AssetClass;
  xid?: string;            // `${ac}:${ISIN | 'S:'+SYMBOL | 'N:'+normalised name}`
  asOf?: string;           // statement date YYYY-MM-DD
  units?: number;
  sym?: string;
  usd?: UsdOrigin;
}

// ── FX (architecture §7.4) ──
export type FxSource = 'live' | 'cache' | 'default';
export interface FxMeta { rate: number; at: string | null; source: FxSource }
export interface FxQuote {
  gbpInr: number; gbpAt: string | null; gbpSource: FxSource;
  usdInr: number | null; usdAt: string | null; usdSource: FxSource | null;
}

// ── INDmoney import (architecture §6.3, §7.3) ──
export type ImportFormat = 'xlsx' | 'csv' | 'setu-csv' | 'json';
export interface ImportRow {
  provider: 'indmoney'; ac: AssetClass; name: string; isin?: string; sym?: string; units?: number;
  ccy: 'INR' | 'USD'; value: number; invested?: number; asOf: string | null; line: number; sheet?: string;
}
export type SkipReason =
  | 'no-identifier' | 'no-value' | 'zero-units' | 'bad-number' | 'total-row' | 'unknown-class' | 'usd-no-rate';
export interface SkippedRow { line: number; reason: SkipReason; label: string }
export interface ParseResult { format: ImportFormat; rows: ImportRow[]; skipped: SkippedRow[]; asOf: string | null; classes: AssetClass[] }
export type ImportErrorCode =
  | 'empty' | 'unsupported-type' | 'too-large' | 'too-many-rows' | 'too-many-cells' | 'zip-bomb'
  | 'no-headers' | 'unreadable' | 'xlsx-unsupported-browser';
export interface ImportError { code: ImportErrorCode; limit?: number }
/** UX Q8: how an overlap was found. Set exactly when overlapWith is set. */
export type OverlapBy = 'isin' | 'symbol' | 'resolved';
export interface PlanItem { row: ImportRow; xid: string; valueInr: number; paidInr: number; existing?: Holding; overlapWith?: Holding; overlapBy?: OverlapBy }
export interface ResolveOptions { signal?: AbortSignal; onProgress?: (done: number, total: number) => void }
export interface ImportPlan {
  asOf: string; covered: AssetClass[];
  add: PlanItem[]; update: PlanItem[]; unchanged: PlanItem[]; remove: Holding[]; overlap: PlanItem[]; skipped: SkippedRow[];
  totals: Record<AssetClass, number>; totalInr: number;
  usd: { rate: number; at: string; source: FxSource } | null;
}
export interface ApplyOptions { includeOverlap: ReadonlySet<string>; today: string; newId: () => string }

// ── ISA (architecture §7.1, ADR-005) ──
export interface IsaRules { overall: number; cashCap: number | null; confirmed: boolean }
export interface TaxYear { label: string; start: string; end: string }
export interface IsaAllowance { year: TaxYear; rules: IsaRules; used: number; usedCash: number; usedSns: number; left: number; over: number }
/** Produced only when paid > 0. isaReturn() returns null otherwise (ADR-005), so pct is always a number. */
export interface IsaReturn { basis: number; gain: number; pct: number }
/** ADR-005 rule 1. Default true = legacy ruleRecord parity. */
export interface IsaWriteOpts { moveValue?: boolean }
export type IsaType = 'isa' | 'cashisa';
export type ContribKind = 'contrib' | 'isaXfer';
/** ADR-005 rule 2. value = balance as typed; contrib and isaXfer are already INSIDE it. */
export interface IsaCreateInput {
  provider: string; type: IsaType; name?: string;
  value: number;
  totalPaidIn?: number | null;
  aer?: number | null;
  contrib: DatedAmount[];
  isaXfer: DatedAmount[];
}
export type IsaInputErrorCode = 'value' | 'paid' | 'aer' | 'amount' | 'date' | 'index';
/** Q11: scalar edits of an existing non-linked ISA. undefined = unchanged; totalPaidIn null = blank = paid 0; aer null = clear. */
export interface IsaFieldsPatch { value?: number; totalPaidIn?: number | null; aer?: number | null; provider?: string; name?: string }
export type IsaFieldError = 'value' | 'paid' | 'aer';

// ── Store additions (architecture §6.4) ──
/** UX Q2: returned by a destructive commit; undo() honours it only if revision is unchanged since. */
export interface UndoToken { readonly rev: number; readonly holdings: readonly Holding[] | undefined }
export type CommitResult = { ok: true; rev: number } | { ok: false; reason: 'quota' | 'unknown' };
export type UndoResult = { ok: true } | { ok: false; reason: 'changed' | 'quota' | 'unknown' };

// ── Lazy sheets (ADR-006, Q12) ──
export type DeployProbe = 'new' | 'same' | 'unknown';
export type SheetKind = 'isa' | 'import' | 'money' | 'holding' | 'account' | 'quick' | 'spend';
/** Syncing, in a word (sync/engine.ts). again = sign in again, gone = the online copy was deleted. */
export interface SyncStatus { st: 'off' | 'ok' | 'busy' | 'offline' | 'retry' | 'again' | 'gone' | 'locked' | 'storage' | 'wrong' | 'moved' | 'reused'; text: string }
export type MoneyForm = 'bill' | 'india' | 'loan' | 'debt' | 'income' | 'budgets' | 'export' | 'reset';
export type SheetLoadState = 'idle' | 'loading' | 'ready' | 'offline' | 'failed' | 'stale';
/** What LazySheetHost hands a lazy sheet (design-system 6.26): the ISA to edit, the field to focus, a dropped file. */
export interface SheetPayload { id?: string; focus?: 'paid'; file?: File; form?: MoneyForm; month?: string; link?: string;
  item?: SpendItem | null; onSaved?: (item: SpendItem | null, undo?: () => void) => void }
/** What a lazy sheet hands back on success: the toast text and, for destructive commits, the Undo token (Q2). */
export interface SheetResult { message?: string; token?: UndoToken }
/** Props every lazy sheet body accepts. onClose() without a result = cancel (nothing saved). */
export interface SheetProps { payload: SheetPayload; onClose: (r?: SheetResult) => void }

export interface NetWorth {
  fx: number; gbp: number; inr: number; inValInr: number; ukValGbp: number;
  bySource: { indmoney: number; isa: number; other: number };
  byCountry: { in: number; uk: number };
}

export interface SplitPlan {
  amt: number;          // monthly total, in `cur`
  cur: 'inr' | 'gbp';
  rate: number;         // 0 = use live rate
  phase: number;        // 0..2
  pct: number[];        // share per fund
  ret: number;          // projection: yearly return %
  step: number;         // yearly step-up %
  years: number;
  start: number | null; // existing India corpus (INR); null = use recorded India holdings
  redirect: boolean;
  view: 'm' | 'y';
}

export interface Transfer {
  d: string;
  gbp: number;
  inr: number;
}

// Computed view types
export interface BankParts {
  sal: number;
  estimated: boolean;
  carry: number;
  other: number;
  moneyIn: number;
  paid: number;
  paidList: BillLine[];
  unpaidList: BillLine[];
  spent: number;
  inv: number;
  adj: number;
  bank: number;
}

export interface BillLine {
  c: { name: string; key: string; amt: number; cur: 'gbp' | 'inr'; every: string };
  amt: number;
  paid: boolean;
  applies: boolean;
}

export interface Nudge {
  id: string;
  tone: 'rani' | 'indigo' | 'marigold' | 'mint' | 'teal';
  icon: 'shield' | 'card' | 'home' | 'chart' | 'rupee' | 'clock';
  title: string;
  body: string;
  cta: string;
  action: string; // e.g. 'tab:spend', 'sheet:bills', 'dismiss'
}

export type Tab = 'home' | 'spend' | 'bills' | 'wealth' | 'settings';
