// Setu CSV template (architecture §6.5, IND-12). Generated in-app as a Blob, so it works offline. Headers + samples only.
import { SETU_HEADER } from './headers.ts';

export function templateCsv(): string {
  return [
    SETU_HEADER.join(','),
    'in_stock,Reliance Industries,INE002A01018,RELIANCE,10,20000,25000,INR,2026-12-12',
    'in_mf,Navi Nifty 50 Index Fund Direct Growth,INF959L01FG4,,1000,18000,20000,INR,2026-12-12',
    'us_stock,Apple Inc,,AAPL,5,800,1000,USD,2026-12-12',
    'in_other,Sovereign Gold Bond,,SGB,1,5000,6000,INR,2026-12-12',
  ].join('\n') + '\n';
}
