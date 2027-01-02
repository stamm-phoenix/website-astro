import type { Modules } from '../model';
import { aktionen, fahrten } from './aktionen';
import { fotos } from './fotos';
import { nikolaus } from './nikolaus-bookings';
import { nikolausDispo } from './nikolaus-dispo';
import { nikolausFahrt } from './nikolaus-fahrt';
import { nikolausHelfende } from './nikolaus-helfende';
import { nikolausSteuerung } from './nikolaus-steuerung';
import { reisetagebuch } from './reisetagebuch';

export function events(_userId: string): Modules {
  return {
    aktionen,
    'aktionen/fahrten': fahrten,
    fotos,
    reisetagebuch,
    nikolaus,
    'nikolaus-dispo': nikolausDispo,
    'nikolaus-fahrt': nikolausFahrt,
    'nikolaus-helfende': nikolausHelfende,
    'nikolaus-steuerung': nikolausSteuerung,
  };
}
