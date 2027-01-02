import type { Modules } from '../model';
import { inventur } from './inventur';
import { sammelbestellungen } from './orders';
import { essensplanungen } from './plan';
import { essensplanungSteuerung } from './steuerung';
import { verleih } from './verleih';
import { essensplanungZutaten } from './zutaten';

/** The staff API and planning tokens bind every operation to the signed-in account. */
export function supplies(_userId: string): Modules {
  return {
    essensplanungen,
    'essensplanung-steuerung': essensplanungSteuerung,
    'essensplanung-zutaten': essensplanungZutaten,
    verleih,
    inventur,
    sammelbestellungen,
  };
}
