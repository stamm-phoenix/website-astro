import type { Modules } from '../model';
import { contributions } from './contributions';
import { costReport } from './cost-centres';
import { receipts } from './receipts';
import { selfReceipt } from './self-receipt';
import { settlements } from './settlements';

export function money(_userId: string): Modules {
  return {
    belege: receipts,
    eigenbeleg: selfReceipt,
    abrechnung: settlements,
    beitraege: contributions,
    kostenstellen: () => costReport(false),
    sphaeren: () => costReport(true),
  };
}
