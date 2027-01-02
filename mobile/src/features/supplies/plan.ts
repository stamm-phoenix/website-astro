import type { LeitungPlanung } from 'api/lib/essen-leitung-model';
import type { PlanungAnsicht, PlanungMahlzeit, PlanungTag } from 'api/lib/essen-planung-model';
import type { Gericht } from 'api/lib/essen-gerichte-model';
import { essensplanungRequest, request } from '../../connection/api';
import type { Action, Load, Section } from '../model';
import { dateValue, day, period, stringValue } from './fields';
import { packingSection } from './plan-packliste';
import { canEdit, planItemForm, planPath, removePlanItem, subpage } from './plan-access';
import { dishSection } from './plan-dishes';
import { participantSection } from './plan-people';
import { shoppingSection } from './plan-shopping';
import { receiptSection } from './plan-receipts';

const staffPath = '/api/intern/essensplanung/meine';

interface PlanList {
  planungen: LeitungPlanung[];
}

function createPlan(): Action {
  return {
    label: 'Planung anlegen',
    fields: [
      { key: 'name', label: 'Name der Planung', required: true },
      { key: 'von', label: 'Erster Tag (JJJJ-MM-TT)', required: true },
      { key: 'bis', label: 'Letzter Tag (JJJJ-MM-TT)', required: true },
    ],
    async run(values) {
      const ersterTag = dateValue(values.von, 'Erster Tag');
      const letzterTag = dateValue(values.bis, 'Letzter Tag');
      if (letzterTag < ersterTag)
        throw new Error('Der letzte Tag darf nicht vor dem ersten liegen.');
      if ((Date.parse(letzterTag) - Date.parse(ersterTag)) / 86_400_000 >= 60)
        throw new Error('Höchstens 60 Tage pro Planung.');
      await request(staffPath, {
        method: 'POST',
        body: { planungName: stringValue(values.name, 150, 'Name', true), ersterTag, letzterTag },
      });
      return 'Planung angelegt.';
    },
  };
}

function editDay(token: string, tag?: PlanungTag): Action {
  return planItemForm(token, 'tage', tag ? 'Tag verschieben' : 'Tag hinzufügen', [
    { key: 'datum', label: 'Datum (JJJJ-MM-TT)', required: true, initial: tag?.datum },
  ], (values) => ({ datum: dateValue(values.datum, 'Datum') }), tag);
}

function mealVersion(meal: PlanungMahlzeit): string {
  return [meal.etag, ...meal.einplanungen.map(({ etag }) => etag)].sort().at(-1) ?? meal.etag;
}

function mealAction(token: string, tag: PlanungTag, meal?: PlanungMahlzeit): Action {
  return {
    label: meal ? 'Mahlzeit umbenennen' : 'Mahlzeit hinzufügen',
    fields: [{ key: 'name', label: 'Name der Mahlzeit', initial: meal?.name, required: true }],
    async run(values) {
      const name = stringValue(values.name, 50, 'Name', true);
      if (meal) {
        await essensplanungRequest(`${planPath}/mahlzeiten/${meal.id}`, token, {
          method: 'PATCH',
          body: { etag: meal.etag, name },
        });
        return 'Mahlzeit gespeichert.';
      }
      await essensplanungRequest(`${planPath}/mahlzeiten`, token, {
        method: 'POST',
        body: { tagId: tag.id, name },
      });
      return 'Mahlzeit hinzugefügt.';
    },
  };
}

function addDish(token: string, meal?: PlanungMahlzeit): Action {
  return {
    label: 'Neues Gericht anlegen',
    fields: [{ key: 'name', label: 'Name des Gerichts', required: true }],
    async run(values) {
      const name = stringValue(values.name, 150, 'Name', true);
      await essensplanungRequest(`${planPath}/gerichte`, token, {
        method: 'POST',
        body: meal ? { name, mahlzeitId: meal.id } : { name },
      });
      return meal ? 'Gericht eingeplant.' : 'Gericht angelegt.';
    },
  };
}

function scheduleDish(token: string, meal: PlanungMahlzeit, dishes: Gericht[]): Action {
  return {
    label: 'Vorhandenes Gericht einplanen',
    fields: [
      {
        key: 'gericht',
        label: 'Gericht',
        required: true,
        choices: dishes.map(({ id, name }) => ({ label: name, value: String(id) })),
      },
    ],
    async run(values) {
      const gerichtId = Number(values.gericht);
      if (!dishes.some(({ id }) => id === gerichtId))
        throw new Error('Bitte ein Gericht auswählen.');
      await essensplanungRequest(`${planPath}/einplanungen`, token, {
        method: 'POST',
        body: { mahlzeitId: meal.id, gerichtId },
      });
      return 'Gericht eingeplant.';
    },
  };
}

const dishStatus = { offen: 'Offen', gekocht: 'Gekocht', ausgelassen: 'Ausgelassen' };

function mealSection(token: string, dayId: number, mealId: number): Load {
  return subpage(token, (view) => {
    const tag = view.tage.find(({ id }) => id === dayId);
    const meal = tag?.mahlzeiten.find(({ id }) => id === mealId);
    if (!tag || !meal) return { title: 'Mahlzeit', rows: [], empty: 'Diese Mahlzeit wurde gelöscht.' };
    const actions = canEdit(view) ? [
      addDish(token, meal), mealAction(token, tag, meal),
      removePlanItem(token, `mahlzeiten/${meal.id}`, mealVersion(meal), 'Mahlzeit löschen',
        `„${meal.name}“ mit ihren Einplanungen löschen?`, 'Mahlzeit gelöscht.'),
    ] : [];
    if (canEdit(view) && view.gerichte.length)
      actions.unshift(scheduleDish(token, meal, view.gerichte));
    return {
      title: meal.name,
      description: day(tag.datum),
      empty: 'Noch keine Gerichte eingeplant.',
      rows: meal.einplanungen.map((entry) => ({
        title: view.gerichte.find(({ id }) => id === entry.gerichtId)?.name ?? 'Gericht',
        subtitle: entry.zustaendig || undefined,
        detail: dishStatus[entry.status],
        open: dishSection(token, entry.gerichtId),
      })),
      actions,
    };
  });
}

function daySection(token: string, dayId: number): Load {
  return subpage(token, (view) => {
    const tag = view.tage.find(({ id }) => id === dayId);
    if (!tag) return { title: 'Tag', rows: [], empty: 'Dieser Tag wurde gelöscht.' };
    return {
      title: day(tag.datum),
      empty: 'Noch keine Mahlzeiten geplant.',
      rows: tag.mahlzeiten.map((meal) => ({
        title: meal.name,
        subtitle:
          meal.einplanungen
            .map((entry) => view.gerichte.find(({ id }) => id === entry.gerichtId)?.name)
            .filter(Boolean)
            .join(' · ') || 'Noch keine Gerichte',
        open: mealSection(token, tag.id, meal.id),
      })),
      actions: canEdit(view) ? [
        mealAction(token, tag),
        editDay(token, tag),
        removePlanItem(token, `tage/${tag.id}`, [tag.etag, ...tag.mahlzeiten.map(mealVersion)].sort().at(-1) ?? tag.etag,
          'Tag löschen', `Den ${day(tag.datum)} mit allen Mahlzeiten löschen?`, 'Tag gelöscht.'),
      ] : [],
    };
  });
}

function planDetails(token: string): Load {
  return subpage(token, (view) => ({
    title: view.name,
    description: view.wartung ? 'Wartungsmodus · Änderungen sind gesperrt' : undefined,
    rows: [
      {
        title: 'Tage und Mahlzeiten',
        detail: String(view.tage.length),
        open: subpage(token, (current) => ({
          title: 'Tage und Mahlzeiten',
          empty: 'Noch keine Tage geplant.',
          actions: canEdit(current) ? [editDay(token)] : [],
          rows: current.tage.map((tag) => ({
            title: day(tag.datum),
            detail: `${tag.mahlzeiten.length} Mahlzeiten`,
            open: daySection(token, tag.id),
          })),
        })),
      },
      {
        title: 'Gerichte',
        detail: String(view.gerichte.length),
        open: subpage(token, (current) => ({
          title: 'Gerichte',
          empty: 'Noch keine Gerichte angelegt.',
          rows: current.gerichte.map((dish) => ({
            title: dish.name,
            detail: `${dish.zutaten.length} Zutaten`,
            open: dishSection(token, dish.id),
          })),
          actions: canEdit(current) ? [addDish(token)] : [],
        })),
      },
      {
        title: 'Teilnehmende',
        detail: String(view.teilnehmende.reduce((sum, group) => sum + group.anzahl, 0)),
        open: subpage(token, (current) => participantSection(current, token)),
      },
      { title: 'Packliste', open: subpage(token, (current) => packingSection(current, token)) },
      { title: 'Einkäufe und Lager', open: subpage(token, (current) => shoppingSection(current, token)) },
      { title: 'Belege', detail: String(view.belege.length), open: subpage(token, (current) => receiptSection(current, token)) },
    ],
  }));
}

export async function essensplanungen(): Promise<Section> {
  const { planungen } = await request<PlanList>(staffPath);
  return {
    empty: 'Du hast noch keine Essensplanungen.',
    actions: [createPlan()],
    rows: planungen.map((plan) => ({
      title: plan.name,
      subtitle: period(plan.ersterTag, plan.letzterTag),
      detail: plan.neu ? 'Neu' : plan.rolle === 'besitzer' ? 'Besitzer*in' : 'Kann bearbeiten',
      open: planDetails(plan.token),
    })),
  };
}
