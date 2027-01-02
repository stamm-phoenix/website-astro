import type { CampflowColumn, CampflowPerson } from 'api/lib/campflow';
import type { FahrtenMailErgebnis } from 'api/lib/fahrten-mail-model';
import { request } from '../../connection/api';
import {
  FAHRT_LABEL,
  FAHRTEN,
  KEINE_ANPASSUNGEN,
  fahrtPersonen,
  freiePlaetze,
  guessSeatColumn,
  planFahrt,
  withDriver,
  withMove,
  withRemoved,
} from '../../modules/generated/web/src/lib/fahrtenPlan';
import type { Fahrt, FahrtAnpassungen, FahrtPerson } from '../../modules/generated/web/src/lib/fahrtenPlan';
import type { FahrerPrioritaet, FahrerPrioritaeten } from '../../modules/generated/web/src/lib/fahrtenPrioritaet';
import type { Action, Row, Section } from '../model';
import { count, join } from './labels';

const priorities: { value: FahrerPrioritaet; label: string }[] = [
  { value: 'zuerst', label: 'Fährt gern' },
  { value: 'normal', label: 'Normal' },
  { value: 'notfalls', label: 'Nur wenn nötig' },
];

function personLabel(person: FahrtPerson): string {
  return join([person.name, person.gruppe]);
}

export function planTrip(title: string, persons: CampflowPerson[], columns: CampflowColumn[], eventId?: string): Section {
  const suggested = { hin: guessSeatColumn(columns, 'hin'), rueck: guessSeatColumn(columns, 'rueck') };
  let seatColumns = { ...suggested };
  let changes: Record<Fahrt, FahrtAnpassungen> = { hin: KEINE_ANPASSUNGEN, rueck: KEINE_ANPASSUNGEN };
  let priority: FahrerPrioritaeten = {};

  function currentPlan(direction: Fahrt): ReturnType<typeof planFahrt> {
    return planFahrt(fahrtPersonen(persons, columns, seatColumns), direction, changes[direction], priority);
  }

  function mailAction(id: string): Action {
    return {
      label: 'Fahrende per E-Mail informieren',
      confirm: 'Den Fahrenden ihre Mitfahrenden für Hin- und Rückfahrt per E-Mail mitteilen?',
      fields: [{ key: 'note', label: 'Nachricht an alle Fahrenden', multiline: true }],
      run: async ({ note }) => {
        const cars = (direction: Fahrt) => currentPlan(direction).autos.map(({ fahrer, mitfahrende }) => ({
          fahrer: fahrer.id, mitfahrende: mitfahrende.map(({ id }) => id),
        }));
        const { gesendet, ohneAdresse, fehlgeschlagen, vorschau } = await request<FahrtenMailErgebnis>(
          `/api/intern/aktionen/${encodeURIComponent(id)}/fahrten-mail`, {
            method: 'POST', body: { fahrten: { hin: cars('hin'), rueck: cars('rueck') }, nachricht: note?.trim() ?? '' },
          },
        );
        return join([
          vorschau ? `Vorschau · Empfänger: ${gesendet.join(', ')}` : `${gesendet.length} E-Mails gesendet`,
          ohneAdresse.length ? `Ohne E-Mail-Adresse: ${ohneAdresse.join(', ')}` : '',
          fehlgeschlagen.length ? `Versand fehlgeschlagen: ${fehlgeschlagen.map(({ name }) => name).join(', ')}` : '',
        ]);
      },
    };
  }

  function directionSection(direction: Fahrt): Section {
    const people = fahrtPersonen(persons, columns, seatColumns);
    const plan = planFahrt(people, direction, changes[direction], priority);
    const rows: Row[] = plan.autos.map((car) => ({
      title: car.fahrer.name,
      subtitle: count(freiePlaetze(car), 'freier Platz', 'freie Plätze'),
      detail: car.mitfahrende.map(personLabel).join('\n') || 'Fährt allein',
    }));
    if (plan.ohnePlatz.length) rows.push({ title: 'Ohne Platz', detail: plan.ohnePlatz.map(personLabel).join('\n') });
    if (plan.entfernt.length) rows.push({ title: 'Nicht in der Planung', detail: plan.entfernt.map(personLabel).join('\n') });

    const actions: Action[] = [{
      label: 'Spalte für Plätze ändern',
      fields: [{
        key: 'column', label: 'Angebotene Plätze', initial: seatColumns[direction],
        choices: [{ value: '', label: 'Keine Spalte' }, ...columns.map(({ id, name }) => ({ value: id, label: name }))],
      }],
      run: async ({ column }) => {
        seatColumns = { ...seatColumns, [direction]: column };
        return 'Spaltenwahl übernommen.';
      },
    }];
    const personChoices = people.map((person) => ({ label: personLabel(person), value: person.id }));
    if (people.length) actions.push({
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
        const current = changes[direction];
        if (change === 'remove' || change === 'restore') {
          changes[direction] = withRemoved(current, id, change === 'remove');
        } else {
          if (current.entfernt.includes(id)) throw new Error('Plane diese Person zuerst wieder ein.');
          const updated = withDriver(current, id, change === 'drive');
          changes[direction] = change === 'unseated' ? withMove(updated, id, null) : updated;
        }
        return 'Einteilung übernommen.';
      },
    });
    const carsWithSeats = plan.autos.filter((car) => freiePlaetze(car) > 0);
    if (carsWithSeats.length) actions.push({
      label: 'Mitfahrt in einem Auto zuweisen',
      fields: [
        { key: 'id', label: 'Person', required: true, choices: personChoices },
        { key: 'driver', label: 'Auto', required: true,
          choices: carsWithSeats.map(({ fahrer }) => ({ label: fahrer.name, value: fahrer.id })) },
      ],
      run: async ({ id, driver }) => {
        if (plan.autos.some(({ fahrer }) => fahrer.id === id) || changes[direction].entfernt.includes(id)) {
          throw new Error('Wähle eine eingeplante Person, die nicht selbst fährt.');
        }
        if (!carsWithSeats.some(({ fahrer }) => fahrer.id === driver)) throw new Error('Wähle ein Auto mit freien Plätzen.');
        changes[direction] = withMove(changes[direction], id, driver);
        return 'Mitfahrt eingeteilt.';
      },
    });
    const drivers = people.filter(({ plaetze }) => plaetze.hin || plaetze.rueck);
    if (drivers.length) actions.push({
      label: 'Fahrbereitschaft ändern',
      fields: [
        { key: 'id', label: 'Person', required: true, choices: drivers.map((person) => ({ label: personLabel(person), value: person.id })) },
        { key: 'priority', label: 'Fahrbereitschaft', required: true, choices: priorities },
      ],
      run: async (values) => {
        const option = priorities.find(({ value }) => value === values.priority);
        if (!option || !drivers.some(({ id }) => id === values.id)) throw new Error('Wähle eine Person und ihre Fahrbereitschaft.');
        priority = { ...priority, [values.id]: option.value };
        return 'Fahrbereitschaft für beide Fahrten übernommen.';
      },
    });
    return {
      title: FAHRT_LABEL[direction],
      description: join([count(plan.autos.length, 'Auto', 'Autos'), `${plan.ohnePlatz.length} ohne Platz`]),
      rows,
      empty: 'Keine Teilnehmenden',
      actions,
    };
  }

  function overview(): Section {
    return {
      title,
      reload: async () => overview(),
      rows: FAHRTEN.map((direction) => ({
        title: FAHRT_LABEL[direction],
        open: async () => directionSection(direction),
      })),
      actions: [
        ...(eventId && FAHRTEN.some((direction) => currentPlan(direction).autos.length) ? [mailAction(eventId)] : []),
        {
          label: 'Änderungen verwerfen',
          confirm: 'Spaltenwahl, Fahrbereitschaft und manuelle Einteilung für beide Fahrten zurücksetzen?',
          run: async () => {
            seatColumns = { ...suggested };
            changes = { hin: KEINE_ANPASSUNGEN, rueck: KEINE_ANPASSUNGEN };
            priority = {};
            return 'Die automatische Planung gilt wieder.';
          },
        },
      ],
    };
  }

  return overview();
}
