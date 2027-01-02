import type { Modules } from '../model';
import { anwesenheit } from './anwesenheit';
import { gruppenstunden } from './gruppenstunden';
import { leitende } from './leitende';
import { mitglieder } from './mitglieder';
import { namiAbgleich } from './nami-abgleich';
import { personen } from './personen';
import { schnupperanfragen } from './schnupperanfragen';

export function people(_userId: string): Modules {
  return {
    anwesenheit,
    gruppenstunden: () => gruppenstunden(false),
    'gruppenstunden-hinweise': () => gruppenstunden(true),
    schnupperanfragen,
    mitglieder,
    personen,
    leitende,
    'nami-abgleich': namiAbgleich,
  };
}
