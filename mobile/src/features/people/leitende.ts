import type { StaffLeitende } from 'api/lib/leitende-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { details } from './presentation';

const path = '/api/intern/pflege/leitende';
const board = 'Vorstand';

interface LeitendeData {
  teams: string[];
  items: StaffLeitende[];
}

function edit(teams: string[], item?: StaffLeitende): Action {
  return {
    label: item ? 'Profil bearbeiten' : 'Profil hinzufügen',
    confirm:
      'Das Profil auf der Website veröffentlichen? Die für den Vorstand hinterlegten Kontaktdaten sind öffentlich.',
    fields: [
      { key: 'name', label: 'Name', initial: item?.name, required: true },
      ...teams.map((team) => ({
        key: `team:${team}`,
        label: team,
        initial: item?.teams.includes(team) ? 'ja' : 'nein',
        choices: [
          { value: 'ja', label: 'Zugeordnet' },
          { value: 'nein', label: 'Nicht zugeordnet' },
        ],
      })),
    ],
    async run(values) {
      const selected = teams.filter((team) => values[`team:${team}`] === 'ja');
      const removesContact =
        item &&
        item.teams.includes(board) &&
        !selected.includes(board) &&
        (item.phone || item.street || item.postalCode || item.city);
      if (removesContact)
        throw new Error(
          'Entferne zuerst die öffentlichen Kontaktdaten, bevor du die Zuordnung zum Vorstand aufhebst.',
        );
      const body = {
        etag: item?.etag,
        name: values.name?.trim() ?? '',
        teams: selected,
        phone: item?.phone ?? '',
        street: item?.street ?? '',
        postalCode: item?.postalCode ?? '',
        city: item?.city ?? '',
      };
      await request(item ? `${path}/${item.id}` : path, { method: item ? 'PATCH' : 'POST', body });
      return item ? 'Profil gespeichert.' : 'Profil hinzugefügt.';
    },
  };
}

function contact(item: StaffLeitende): Action {
  return {
    label: 'Öffentliche Kontaktdaten bearbeiten',
    confirm: `Die Kontaktdaten von ${item.name} auf der Website veröffentlichen?`,
    fields: [
      { key: 'phone', label: 'Telefon', initial: item.phone },
      { key: 'street', label: 'Straße und Hausnummer', initial: item.street },
      { key: 'postalCode', label: 'PLZ', initial: item.postalCode },
      { key: 'city', label: 'Ort', initial: item.city },
    ],
    async run(values) {
      const phone = values.phone?.trim() ?? '';
      const street = values.street?.trim() ?? '';
      const postalCode = values.postalCode?.trim() ?? '';
      const city = values.city?.trim() ?? '';
      if (postalCode && !/^\d{5}$/.test(postalCode))
        throw new Error('Gib eine fünfstellige PLZ ein.');
      if ((street || postalCode || city) && !(street && postalCode && city)) {
        throw new Error(
          'Gib für die Adresse Straße, PLZ und Ort an oder lass alle drei Felder leer.',
        );
      }
      await request(`${path}/${item.id}`, {
        method: 'PATCH',
        body: {
          etag: item.etag,
          name: item.name,
          teams: item.teams,
          phone,
          street,
          postalCode,
          city,
        },
      });
      return 'Kontaktdaten gespeichert.';
    },
  };
}

async function detail(id: string): Promise<Section> {
  const data = await request<LeitendeData>(path);
  const item = data.items.find((person) => person.id === id);
  if (!item) return { rows: [], empty: 'Das Profil wurde gelöscht.' };
  const isBoard = item.teams.includes(board);
  const actions = [edit(data.teams, item)];
  if (isBoard) actions.push(contact(item));
  actions.push({
    label: 'Profil löschen',
    confirm: `Das Profil von ${item.name} von der Website entfernen?`,
    async run() {
      await request(`${path}/${item.id}`, { method: 'DELETE', etag: item.etag });
      return 'Profil gelöscht.';
    },
  });
  return {
    title: item.name,
    rows: details([
      ['Teams', item.teams.join(', ') || 'Ohne Team'],
      ['Foto', item.hasImage ? 'Hinterlegt' : 'Kein Foto hinterlegt'],
      ['Öffentliches Telefon', isBoard ? item.phone : undefined],
      [
        'Öffentliche Adresse',
        isBoard
          ? [item.street, [item.postalCode, item.city].filter(Boolean).join(' ')]
              .filter(Boolean)
              .join(', ')
          : undefined,
      ],
    ]),
    actions,
  };
}

export async function leitende(): Promise<Section> {
  const data = await request<LeitendeData>(path);
  const rows: Row[] = data.items.map((item) => ({
    title: item.name,
    subtitle: item.teams.join(' · ') || 'Ohne Team',
    open: () => detail(item.id),
  }));
  return { rows, actions: [edit(data.teams)], empty: 'Keine Profile angelegt.' };
}
