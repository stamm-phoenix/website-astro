import type { CampflowColumn, CampflowPerson } from 'api/lib/campflow';
import {
  FAHRT_LABEL,
  FAHRTEN,
  fahrtPersonen,
  freiePlaetze,
  guessSeatColumn,
  planFahrt,
  withDriver,
  withMove,
  withRemoved,
} from '../../modules/generated/web/src/lib/fahrtenPlan';
import type { Fahrt, FahrtAnpassungen, FahrtPerson } from '../../modules/generated/web/src/lib/fahrtenPlan';
import type { Field, Row, Section } from '../model';
import { count, join } from './labels';

function personLabel(person: FahrtPerson): string {
  return join([person.name, person.gruppe]);
}

function planWithChanges(
  people: FahrtPerson[],
  direction: Fahrt,
  changes?: FahrtAnpassungen,
): Section {
  const plan = planFahrt(people, direction, changes);
  const adjustments = changes ?? { fahrer: [], keinFahrer: [], entfernt: [], verschoben: [] };
  const personChoices = people.map((person) => ({ label: personLabel(person), value: person.id }));
  const rows: Row[] = plan.autos.map((car) => ({
    title: car.fahrer.name,
    subtitle: count(freiePlaetze(car), 'freier Platz', 'freie Plätze'),
    detail: car.mitfahrende.map(personLabel).join('\n') || 'Fährt allein',
  }));
  for (const [label, people] of [
    ['Ohne Platz', plan.ohnePlatz],
    ['Nicht in der Planung', plan.entfernt],
  ] as const) {
    if (people.length) rows.push({ title: label, detail: people.map(personLabel).join('\n') });
  }
  return {
    title: FAHRT_LABEL[direction],
    description: join([
      count(plan.autos.length, 'Auto', 'Autos'),
      `${plan.ohnePlatz.length} ohne Platz`,
    ]),
    rows,
    empty: 'Keine Teilnehmenden',
    actions: people.length ? [
      {
        label: 'Person einteilen',
        fields: [
          { key: 'id', label: 'Person', required: true, choices: personChoices },
          {
            key: 'change', label: 'Einteilung', required: true,
            choices: [
              { label: 'Fährt selbst', value: 'drive' },
              { label: 'Fährt mit', value: 'ride' },
              { label: 'Ohne Platz', value: 'unseated' },
              { label: 'Aus Planung nehmen', value: 'remove' },
              { label: 'Wieder einplanen', value: 'restore' },
            ],
          },
        ],
        run: async ({ id, change }) => {
          const person = people.find((candidate) => candidate.id === id);
          if (!person) throw new Error('Bitte wähle eine Person aus.');
          if (change === 'drive' && !person.plaetze[direction]) {
            throw new Error('Diese Person hat keine Plätze für diese Fahrt angeboten.');
          }
          if (change === 'remove' || change === 'restore') {
            return planWithChanges(people, direction, withRemoved(adjustments, id, change === 'remove'));
          }
          if (adjustments.entfernt.includes(id)) {
            throw new Error('Plane diese Person zuerst wieder ein.');
          }
          const next = withDriver(adjustments, id, change === 'drive');
          return planWithChanges(people, direction, change === 'unseated' ? withMove(next, id, null) : next);
        },
      },
    ] : undefined,
  };
}

export function planTrip(title: string, persons: CampflowPerson[], columns: CampflowColumn[]): Section {
  return {
    title,
    rows: FAHRTEN.map((direction): Row => ({
      title: FAHRT_LABEL[direction],
      open: async () => {
        const guessed = guessSeatColumn(columns, direction);
        const plan = (column: string): Section => {
          const people = fahrtPersonen(persons, columns, { hin: '', rueck: '', [direction]: column });
          return planWithChanges(people, direction);
        };
        const selection: Field = {
          key: 'column',
          label: 'Angebotene Plätze',
          choices: [{ value: '', label: 'Keine Spalte' }, ...columns.map(({ id, name }) => ({
            value: id,
            label: name,
          }))],
          initial: guessed,
        };
        const section = plan(guessed);
        return {
          ...section,
          actions: [
            {
              label: 'Spalte für Plätze ändern',
              fields: [selection],
              run: async ({ column }) => plan(column),
            },
            ...(section.actions ?? []),
          ],
        };
      },
    })),
  };
}
