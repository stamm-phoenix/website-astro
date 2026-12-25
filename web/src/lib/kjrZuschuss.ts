// The KJR grant rules are shared with the API. Edit them in api/lib/kjr-zuschuss.ts.
export {
  KJR_BETREUER_AGE,
  KJR_MIN_TEILNEHMENDE_PER_BETREUER,
  betreuungsschluessel,
  countKjrPersons,
  countNights,
  isKjrBetreuer,
  isKjrBetreuerAge,
  kjrHerkunft,
  kjrZuschuss,
  toKjrPerson,
} from '../../../api/lib/kjr-zuschuss';
export type { KjrPersonenZahlen } from '../../../api/lib/kjr-zuschuss';
