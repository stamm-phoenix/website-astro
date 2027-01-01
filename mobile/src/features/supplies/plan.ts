import type { LeitungPlanung } from 'api/lib/essen-leitung-model';
import type { PlanungAnsicht, PlanungMahlzeit, PlanungTag } from 'api/lib/essen-planung-model';
import type { Gericht } from 'api/lib/essen-gerichte-model';
import { essensplanungRequest, request } from '../../connection/api';
import type { Action, Load, Row, Section } from '../model';
import { dateValue, day, period, stringValue } from './fields';
import { packingSection } from './plan-packliste';

const staffPath = '/api/intern/essensplanung/meine';
const planPath = '/api/essensplanung/planung';

interface PlanList {
  planungen: LeitungPlanung[];
}

function subpage(token: string, map: (view: PlanungAnsicht) => Section): Load {
  const load: Load = async () => ({
    ...map(await essensplanungRequest<PlanungAnsicht>(planPath, token)),
    reload: load,
  });
  return load;
}

function canEdit(view: PlanungAnsicht): boolean {
  return view.zugang !== 'lesen' && !view.wartung;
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

function addDay(token: string): Action {
  return {
    label: 'Tag hinzufügen',
    fields: [{ key: 'datum', label: 'Datum (JJJJ-MM-TT)', required: true }],
    async run(values) {
      await essensplanungRequest(`${planPath}/tage`, token, {
        method: 'POST',
        body: { datum: dateValue(values.datum, 'Datum') },
      });
      return 'Tag hinzugefügt.';
    },
  };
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
    if (!tag || !meal) throw new Error('Diese Mahlzeit gibt es nicht mehr.');
    const actions = canEdit(view) ? [addDish(token, meal), mealAction(token, tag, meal)] : [];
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
    if (!tag) throw new Error('Diesen Tag gibt es nicht mehr.');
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
      actions: canEdit(view) ? [mealAction(token, tag)] : [],
    };
  });
}

function quantity(menge: number | null, einheit: string | null): string | undefined {
  if (menge === null) return undefined;
  const unit = einheit === 'stueck' ? 'Stück' : einheit;
  return [menge.toLocaleString('de-DE'), unit].filter(Boolean).join(' ');
}

function dishSection(token: string, dishId: number): Load {
  return subpage(token, (view) => {
    const dish = view.gerichte.find(({ id }) => id === dishId);
    if (!dish) throw new Error('Dieses Gericht gibt es nicht mehr.');
    return {
      title: dish.name,
      description: dish.personen === null ? undefined : `Grundrezept für ${dish.personen} Personen`,
      rows: [
        ...dish.zutaten.map((item) => ({
          title: view.zutaten.find(({ id }) => id === item.planungZutatId)?.name ?? 'Zutat',
          subtitle: item.hinweis || undefined,
          detail: quantity(item.menge, item.einheit),
        })),
        ...(dish.anleitung ? [{ title: 'Zubereitung', subtitle: dish.anleitung }] : []),
        ...(dish.notiz ? [{ title: 'Notiz', subtitle: dish.notiz }] : []),
        ...(dish.werkzeuge.length
          ? [{ title: 'Werkzeug', subtitle: dish.werkzeuge.join(' · ') }]
          : []),
      ],
      empty: 'Noch keine Rezeptangaben.',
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
          actions: canEdit(current) ? [addDay(token)] : [],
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
        open: subpage(token, participantSection),
      },
      { title: 'Packliste', open: subpage(token, (current) => packingSection(current, token)) },
      { title: 'Einkäufe und Lager', open: subpage(token, shoppingSection) },
      { title: 'Belege', detail: String(view.belege.length), open: subpage(token, receiptSection) },
    ],
  }));
}

function participantSection(view: PlanungAnsicht): Section {
  const diet = { alles: 'Ohne besondere Ernährung', vegetarisch: 'Vegetarisch', vegan: 'Vegan' };
  return {
    title: 'Teilnehmende',
    empty: 'Noch keine Teilnehmenden eingetragen.',
    rows: view.teilnehmende.map((entry) => ({
      title: view.gruppen.find(({ id }) => id === entry.gruppeId)?.name ?? 'Gruppe',
      subtitle: [diet[entry.ernaehrung], entry.hinweis].filter(Boolean).join(' · '),
      detail: String(entry.anzahl),
    })),
  };
}

function shoppingSection(view: PlanungAnsicht): Section {
  const stock: Row[] = view.bestand.map((item) => ({
    title: view.zutaten.find(({ id }) => id === item.planungZutatId)?.name ?? 'Zutat',
    subtitle: item.hinweis || undefined,
    detail: quantity(item.menge, item.einheit),
  }));
  return {
    title: 'Einkäufe und Lager',
    empty: 'Noch keine Einkäufe eingetragen.',
    rows: [
      {
        title: 'Lagerbestand',
        detail: String(stock.length),
        open: async () => ({
          title: 'Lagerbestand',
          rows: stock,
          empty: 'Noch kein Lagerbestand eingetragen.',
        }),
      },
      ...view.einkaeufe.map((item) => ({
        title: item.name,
        subtitle:
          [
            item.datum ? day(item.datum) : '',
            view.geschaefte.find(({ id }) => id === item.geschaeftId)?.name,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        detail: item.abgeschlossen ? 'Abgeschlossen' : 'Offen',
      })),
    ],
  };
}

function receiptSection(view: PlanungAnsicht): Section {
  return {
    title: 'Belege',
    empty: 'Noch keine Belege erfasst.',
    rows: view.belege.map((beleg) => ({
      title: beleg.haendler || 'Beleg',
      subtitle: [
        day(beleg.datum),
        beleg.bezahltVon,
        beleg.erstattet ? 'Erstattet' : 'Offen',
        beleg.notiz,
      ]
        .filter(Boolean)
        .join(' · '),
      detail: (beleg.betragCent / 100).toLocaleString('de-DE', {
        style: 'currency',
        currency: 'EUR',
      }),
    })),
  };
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
