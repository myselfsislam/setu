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
  fx?: number;            // cached GBP/INR rate
  efMonths?: number;      // emergency fund target in months
  cardBal?: number;       // Indian credit card balance (INR)
  emi?: number;
  sip?: number;
  indiaOther?: number;
  goalHome?: { amount?: number; year?: number; pct?: number };
  goalRetire?: { amount?: number; year?: number };
  ukDebts?: UKDebt[];
  debts?: Record<string, { name?: string; bal?: number; emi?: number; src?: 'uk' | 'in' }>;
  indiaItems?: IndiaItem[];
  ukItems?: UKItem[];
  autoPaid?: boolean;
  rentDay?: number;    // day of month rent is due
  everyday?: number;   // monthly spending budget GBP
  moved?: string;      // ISO date moved to UK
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
  src: 'uk' | 'in';
  every: 'month' | 'quarter' | 'year';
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
}

export interface MonthData {
  salary?: number;  // actual salary received that month
  carry?: number;   // carried from previous month
}

export interface BillPayment {
  key: string;
  status: 'paid' | 'unpaid' | 'skipped';
  amt?: number;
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
  pay?: Record<string, BillPayment>;    // bill payment state per month
  months?: Record<string, MonthData>;
  bankAdj?: Record<string, number>;
  dismissedDupes?: string[];
  dismissedNudges?: string[];
  installSeen?: boolean;
  ilr?: { trips?: Trip[] };
  ap?: AutopilotRec[];     // autopilot records
  transfers?: Transfer[];
  lock?: boolean;
  remind?: boolean;
}

export interface Trip {
  id: string;
  from: string;  // YYYY-MM-DD
  to: string;
  note?: string;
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

export type Tab = 'home' | 'spend' | 'bills' | 'wealth' | 'plan' | 'settings';
