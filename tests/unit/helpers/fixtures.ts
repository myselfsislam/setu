// Shared fixtures: F1 (legacy-shaped) and F2 (INDmoney + ISAs), from architecture §15 / AC NW-1, ISA-2.
import type { FxQuote, Holding } from '../../../src/lib/types.ts';

export const TODAY = '2026-12-12';
export const FX: FxQuote = { gbpInr: 120, gbpAt: TODAY, gbpSource: 'live', usdInr: 85, usdAt: TODAY, usdSource: 'live' };
export const gbp = (n: number) => (n < 0 ? '−' : '') + '£' + Math.round(Math.abs(n)).toLocaleString('en-GB');
export const inrCompact = (n: number) => { const a = Math.abs(n); return a >= 1e7 ? '₹' + (a / 1e7).toFixed(1) + ' Cr' : a >= 1e5 ? '₹' + (a / 1e5).toFixed(1) + ' L' : '₹' + Math.round(a).toLocaleString('en-IN'); };
export const freeze = <T>(x: T): T => { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; };

export const cashIsa = (): Holding => ({ id: 'c1', name: 'Plum Cash ISA', cty: 'uk', type: 'cashisa', value: 8000, paid: 8000, provider: 'Plum',
  hist: [['2026-04-06', 8000]], contrib: [['2026-04-05', 5000], ['2026-04-06', 3000]] });
export const snsIsa = (): Holding => ({ id: 's1', name: 'Plum Stocks & Shares ISA', cty: 'uk', type: 'isa', value: 12000, paid: 12000, provider: 'Plum',
  hist: [['2026-11-01', 12000]], contrib: [['2026-06-01', 10000], ['2026-11-01', 2000]] });
export const ind = (id: string, ac: Holding['ac'], v: number, xid: string): Holding =>
  ({ id, name: id, cty: 'in', type: ac === 'in_mf' ? 'mf' : 'shares', value: v, paid: v, src: 'indmoney', ac, xid, asOf: TODAY, rate: 0, hist: [[TODAY, v]] });
export const F2 = (): Holding[] => [ind('i1', 'in_stock', 1_000_000, 'in_stock:INE000000001'), ind('i2', 'in_mf', 3_000_000, 'in_mf:INF000000001'),
  ind('i3', 'us_stock', 600_000, 'us_stock:S:AAPL'), cashIsa(), snsIsa()];
export const F1 = (): Holding[] => [
  { id: 'a', name: 'Vanguard ISA', cty: 'uk', type: 'isa', value: 15000, paid: 12000 },
  { id: 'b', name: 'Axis MF', cty: 'in', type: 'mf', value: 500000, paid: 400000, src: 'mf', code: '120503', isin: 'INF846K01EW2' },
  { id: 'c', name: 'EPF', cty: 'in', type: 'epf', value: 800000, paid: 800000 },
];

export const CSV1 = [
  'INDmoney Holdings Report,,,,,',
  'Statement date: 12 Dec 2026,,,,,',
  'Asset Type,Name,ISIN,Symbol,Quantity,Invested Value,Current Value (INR),Current Value (USD)',
  'Equity,Reliance Industries,INE002A01018,RELIANCE,100,200000,250000,',
  'Equity,TCS,INE467B01029,TCS,50,150000,180000,',
  'Mutual Fund,Axis Bluechip Direct Growth,INF846K01EW2,,1000,90000,100000,',
  'US Stocks,Apple Inc,,AAPL,5,,,1000',
  '"Equity","<img src=x onerror=alert(1)>",INE009A01021,INFY,10,10000,12000,',
  'Equity,"=HYPERLINK(""http://evil"")",INE040A01034,HDFCBANK,1,1000,1500,',
  'Equity,Sold Co,INE111A01011,SOLD,0,0,0,',
  'Total,,,,,,544500,',
].join('\r\n');

export const SETU_T = 'asset_class,name,isin,symbol,units,invested,current_value,currency,as_of\n' +
  'in_stock,Reliance,INE002A01018,RELIANCE,10,20000,25000,INR,2026-12-12\n' +
  'us_stock,Apple,,AAPL,5,800,1000,USD,2026-12-12\n' +
  'in_other,Gold bond,,SGB,1,5000,6000,INR,2026-12-12\n';
