import type { EssenKatalog } from 'api/lib/essen-gerichte-model';
import type { PlanungAnsicht } from 'api/lib/essen-planung-model';
import type {
  Ernaehrung,
  PlanungGruppe,
  Teilnehmende,
  TeilnehmendeInput,
} from 'api/lib/essen-teilnehmende-model';
import { essensplanungRequest } from '../../connection/api';
import type { Action, Section } from '../model';
import { choices, day, decimal, stringValue, whole, yesNo } from './fields';
import { canEdit, planItemForm, planPath, removePlanItem, subpage } from './plan-access';

const diet: Record<Ernaehrung, string> = {
  alles: 'Ohne besondere Ernährung',
  vegetarisch: 'Vegetarisch',
  vegan: 'Vegan',
};

function groupForm(token: string, group?: PlanungGruppe): Action {
  return planItemForm(
    token,
    'gruppen',
    group ? 'Gruppe bearbeiten' : 'Gruppe anlegen',
    [
      { key: 'name', label: 'Name', initial: group?.name, required: true },
      {
        key: 'faktor',
        label: 'Portionsfaktor',
        initial: String(group?.faktor ?? 1),
        required: true,
      },
    ],
    (values) => ({
      name: stringValue(values.name, 50, 'Name', true),
      faktor: decimal(values.faktor, 0.01, 5, 2, 'Portionsfaktor'),
    }),
    group
  );
}

export function participantInput(
  view: Pick<PlanungAnsicht, 'gruppen' | 'tage'>,
  allergens: EssenKatalog['unvertraeglichkeiten'],
  values: Record<string, string>,
  entry?: Teilnehmende
): TeilnehmendeInput {
  const gruppeId = Number(values.gruppe);
  if (!view.gruppen.some(({ id }) => id === gruppeId))
    throw new Error('Bitte eine Gruppe auswählen.');
  const ernaehrung = values.ernaehrung as Ernaehrung;
  if (!Object.hasOwn(diet, ernaehrung)) throw new Error('Bitte eine Ernährung auswählen.');
  const mealIds = view.tage.flatMap(({ mahlzeiten }) => mahlzeiten.map(({ id }) => id));
  const vonMahlzeitId = values.von ? Number(values.von) : null;
  const bisMahlzeitId = values.bis ? Number(values.bis) : null;
  const first = vonMahlzeitId === null ? 0 : mealIds.indexOf(vonMahlzeitId);
  const last = bisMahlzeitId === null ? mealIds.length : mealIds.indexOf(bisMahlzeitId);
  if (first < 0 || last < first) throw new Error('Bitte einen gültigen Zeitraum auswählen.');
  const shown = new Set(allergens.map(({ id }) => id));
  return {
    gruppeId,
    ernaehrung,
    anzahl: whole(values.anzahl, 1, 2000, 'Anzahl'),
    unvertraeglichkeiten: [
      ...(entry?.unvertraeglichkeiten.filter((id) => !shown.has(id)) ?? []),
      ...allergens.filter(({ id }) => values[`allergen-${id}`] === 'yes').map(({ id }) => id),
    ],
    vonMahlzeitId,
    bisMahlzeitId,
    hinweis: stringValue(values.hinweis, 200, 'Hinweis'),
  };
}

function participantForm(
  view: PlanungAnsicht,
  token: string,
  allergens: EssenKatalog['unvertraeglichkeiten'],
  entry?: Teilnehmende
): Action {
  const meals = view.tage.flatMap((tag) =>
    tag.mahlzeiten.map((meal) => ({
      label: `${day(tag.datum)} · ${meal.name}`,
      value: String(meal.id),
    }))
  );
  return planItemForm(
    token,
    'teilnehmende',
    entry ? 'Teilnehmende bearbeiten' : 'Teilnehmende hinzufügen',
    [
      {
        key: 'gruppe',
        label: 'Gruppe',
        initial: entry ? String(entry.gruppeId) : undefined,
        required: true,
        choices: view.gruppen.map(({ id, name }) => ({ label: name, value: String(id) })),
      },
      {
        key: 'ernaehrung',
        label: 'Ernährung',
        initial: entry?.ernaehrung ?? 'alles',
        choices: choices(diet),
      },
      { key: 'anzahl', label: 'Anzahl', initial: entry?.anzahl.toString(), required: true },
      {
        key: 'von',
        label: 'Ab Mahlzeit',
        initial: entry?.vonMahlzeitId?.toString(),
        choices: [{ value: '', label: 'Ab Beginn' }, ...meals],
      },
      {
        key: 'bis',
        label: 'Bis einschließlich Mahlzeit',
        initial: entry?.bisMahlzeitId?.toString(),
        choices: [{ value: '', label: 'Bis zum Ende' }, ...meals],
      },
      { key: 'hinweis', label: 'Hinweis', initial: entry?.hinweis },
      ...allergens.map(({ id, name }) => ({
        key: `allergen-${id}`,
        label: name,
        initial: entry?.unvertraeglichkeiten.includes(id) ? 'yes' : 'no',
        choices: yesNo,
      })),
    ],
    (values) => participantInput(view, allergens, values, entry),
    entry
  );
}

function groups(view: PlanungAnsicht, token: string): Section {
  return {
    title: 'Gruppen',
    empty: 'Noch keine Gruppen angelegt.',
    actions: canEdit(view) ? [groupForm(token)] : [],
    rows: view.gruppen.map((group) => ({
      title: group.name,
      detail: `× ${group.faktor.toLocaleString('de-DE')}`,
      actions: canEdit(view)
        ? [
            groupForm(token, group),
            ...(!view.teilnehmende.some(({ gruppeId }) => gruppeId === group.id)
              ? [
                  removePlanItem(
                    token,
                    `gruppen/${group.id}`,
                    group.etag,
                    'Gruppe löschen',
                    `Gruppe „${group.name}“ löschen?`,
                    'Gruppe gelöscht.'
                  ),
                ]
              : []),
          ]
        : [],
    })),
  };
}

export async function participantSection(view: PlanungAnsicht, token: string): Promise<Section> {
  const { unvertraeglichkeiten } = await essensplanungRequest<EssenKatalog>(
    `${planPath}/katalog`,
    token
  );
  const editable = canEdit(view);
  return {
    title: 'Teilnehmende',
    actions:
      editable && view.gruppen.length ? [participantForm(view, token, unvertraeglichkeiten)] : [],
    rows: [
      {
        title: 'Gruppen',
        detail: String(view.gruppen.length),
        open: subpage(token, (fresh) => groups(fresh, token)),
      },
      ...view.teilnehmende.map((entry) => ({
        title: view.gruppen.find(({ id }) => id === entry.gruppeId)?.name ?? 'Gruppe',
        subtitle: [
          diet[entry.ernaehrung],
          ...unvertraeglichkeiten
            .filter(({ id }) => entry.unvertraeglichkeiten.includes(id))
            .map(({ name }) => name),
          entry.hinweis,
        ]
          .filter(Boolean)
          .join(' · '),
        detail: String(entry.anzahl),
        actions: editable
          ? [
              participantForm(view, token, unvertraeglichkeiten, entry),
              removePlanItem(
                token,
                `teilnehmende/${entry.id}`,
                entry.etag,
                'Teilnehmende entfernen',
                'Diesen Teilnehmendeneintrag entfernen?',
                'Eintrag entfernt.'
              ),
            ]
          : [],
      })),
    ],
  };
}
