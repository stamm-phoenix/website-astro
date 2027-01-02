import type { StaffLeitende } from 'api/lib/leitende-model';
import { origin, request } from '../../connection/api';
import { pickImage, uploadPhoto } from '../../platform/files';
import type { Action, Row, Section } from '../model';
import { details, matches } from './presentation';

const path = '/api/intern/pflege/leitende';
const board = 'Vorstand';

interface LeitendeData {
  teams: string[];
  items: StaffLeitende[];
}

function edit(teams: string[], item?: StaffLeitende, selectedTeam?: string): Action {
  return {
    label: item ? 'Profil bearbeiten' : 'Profil hinzufügen',
    confirm:
      'Das Profil auf der Website veröffentlichen? Die für den Vorstand hinterlegten Kontaktdaten sind öffentlich.',
    fields: [
      { key: 'name', label: 'Name', initial: item?.name, required: true },
      ...teams.map((team) => ({
        key: `team:${team}`,
        label: team,
        initial: (item ? item.teams.includes(team) : team === selectedTeam) ? 'ja' : 'nein',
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

function photoActions(item: StaffLeitende): Action[] {
  const url = `${path}/${item.id}/foto`;
  const actions: Action[] = [{
    label: item.hasImage ? 'Foto ändern' : 'Foto hinzufügen',
    confirm: `Ein Profilfoto für ${item.name} auswählen und auf der Website veröffentlichen?`,
    async run() {
      const base64 = await pickImage();
      if (!base64) return '';
      await uploadPhoto(url, base64, item.etag);
      return 'Foto gespeichert.';
    },
  }];
  if (item.hasImage) actions.push({
    label: 'Foto entfernen',
    confirm: `Das Foto von ${item.name} entfernen?`,
    async run() {
      await request(url, { method: 'DELETE', etag: item.etag });
      return 'Foto entfernt.';
    },
  });
  return actions;
}

async function detail(id: string): Promise<Section> {
  const data = await request<LeitendeData>(path);
  const item = data.items.find((person) => person.id === id);
  if (!item) return { rows: [], empty: 'Das Profil wurde gelöscht.' };
  const isBoard = item.teams.includes(board);
  const actions = [edit(data.teams, item)];
  if (isBoard) actions.push(contact(item));
  actions.push(...photoActions(item));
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
    rows: [
      ...(item.hasImage ? [{
        title: 'Profilfoto',
        imageUrl: `${origin}/api/leitende/${encodeURIComponent(item.id)}/image?${encodeURIComponent(item.etag)}`,
      }] : []),
      ...details([
      ['Teams', item.teams.join(', ') || 'Ohne Team'],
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
    ],
    actions,
  };
}

async function profiles(team?: string, query = ''): Promise<Section> {
  return profileList(await request<LeitendeData>(path), team, query);
}

function profileList(data: LeitendeData, team?: string, query = ''): Section {
  const filtered = data.items.filter((item) => matches(query, [item.name, ...item.teams]));
  const rows: Row[] = filtered.filter((item) => !team || item.teams.includes(team)).map((item) => ({
    title: item.name,
    subtitle: item.teams.join(' · ') || 'Ohne Team',
    open: () => detail(item.id),
  }));
  if (!team) {
    rows.unshift(...data.teams.map((name): Row => ({
      title: name,
      subtitle: String(filtered.filter((item) => item.teams.includes(name)).length),
      open: () => profiles(name, query),
    })));
  }
  return {
    title: team,
    reload: () => profiles(team, query),
    rows,
    actions: [edit(data.teams, undefined, team), {
      label: 'Leitende suchen',
      fields: [{ key: 'query', label: 'Name oder Team', initial: query }],
      run: ({ query }) => profiles(team, query?.trim()),
    }],
    empty: 'Keine passenden Profile gefunden.',
  };
}

export async function leitende(): Promise<Section> {
  return profiles();
}
