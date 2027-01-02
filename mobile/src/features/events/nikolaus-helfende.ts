import type { HelperRole } from 'api/lib/nikolaus-einteilung';
import type { HelperInput } from 'api/lib/validation/nikolaus-helfende';
import type {
  StaffNikolausEinteilungData,
  StaffNikolausHelfendeData,
  StaffNikolausHelper,
} from '../../modules/generated/web/src/lib/types/nikolausStaff';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { count, day, join } from './labels';
import { detailRow, nikolausRoot, nikolausStatus } from './nikolaus-bookings';

const path = '/api/intern/pflege/nikolaus-helfende';
const roles: readonly HelperRole[] = ['Nikolaus', 'Krampus', 'Fahrer*in', 'Engerl', 'Küche'];

function newHelper(): HelperInput {
  return { name: '', notes: '', availability: {}, positiveTags: [], negativeTags: [] };
}

function helperValues(helper: StaffNikolausHelper): HelperInput {
  const { name, notes, availability, positiveTags, negativeTags } = helper;
  return { name, notes, availability, positiveTags, negativeTags };
}

async function saveHelper(input: HelperInput, helper?: StaffNikolausHelper): Promise<string> {
  if (!input.name || input.name.length > 100) throw new Error('Bitte gib einen Namen mit bis zu 100 Zeichen ein.');
  if (input.notes.length > 500) throw new Error('Bemerkungen dürfen höchstens 500 Zeichen lang sein.');
  if (helper) {
    await request(`${path}/${encodeURIComponent(helper.id)}`, {
      method: 'PATCH', body: { ...input, etag: helper.etag },
    });
    return 'Helfende Person gespeichert.';
  }
  await request(path, { method: 'POST', body: input });
  return 'Helfende Person hinzugefügt.';
}

function editProfile(helper?: StaffNikolausHelper): Action {
  const initial = helper ? helperValues(helper) : newHelper();
  return {
    label: helper ? 'Name und Bemerkungen bearbeiten' : 'Helfende Person hinzufügen',
    fields: [
      { key: 'name', label: 'Name', initial: initial.name, required: true },
      { key: 'notes', label: 'Bemerkungen', initial: initial.notes, multiline: true },
      { key: 'prefer', label: 'Bevorzugt zu Familien mit (je Merkmal eine Zeile)', initial: initial.positiveTags.join('\n'), multiline: true },
      { key: 'avoid', label: 'Nicht zu Familien mit (je Merkmal eine Zeile)', initial: initial.negativeTags.join('\n'), multiline: true },
    ],
    run: ({ name, notes, prefer, avoid }) => {
      const tags = (value = '') => value.split('\n').map((item) => item.trim()).filter(Boolean);
      return saveHelper({
        ...initial, name: name?.trim() ?? '', notes: notes?.trim() ?? '',
        positiveTags: tags(prefer), negativeTags: tags(avoid),
      }, helper);
    },
  };
}

function editAvailability(date: string, helper: StaffNikolausHelper): Action {
  return {
    label: 'Verfügbarkeit bearbeiten',
    fields: roles.map((role) => ({
      key: role, label: role, initial: helper.availability[date]?.includes(role) ? 'yes' : 'no',
      choices: [{ value: 'yes', label: 'Verfügbar' }, { value: 'no', label: 'Nicht verfügbar' }],
    })),
    run: (values) => saveHelper(
      {
        ...helperValues(helper),
        availability: { ...helper.availability, [date]: roles.filter((role) => values[role] === 'yes') },
      },
      helper,
    ),
  };
}

function loadHelpers(): Promise<StaffNikolausHelfendeData> {
  return request<StaffNikolausHelfendeData>(`${nikolausRoot}/helfende`);
}

async function helperDetail(id: string, selectedDate?: string): Promise<Section> {
  const [data, status] = await Promise.all([loadHelpers(), nikolausStatus()]);
  const helper = data.persons.find((person) => person.id === id);
  if (!helper) throw new Error('Diese helfende Person ist nicht mehr eingetragen.');
  const writable = status.staffActive && !status.maintenance;
  if (selectedDate) {
    if (!data.days.some(({ date }) => date === selectedDate)) throw new Error('Dieser Besuchstag ist entfallen.');
    const locked = data.lockedDays?.includes(selectedDate);
    return {
      title: day(selectedDate),
      description: join([helper.name, locked ? 'Gesperrt' : '']),
      rows: (helper.availability[selectedDate] ?? []).map((role) => ({ title: role })),
      empty: 'Keine Verfügbarkeit eingetragen',
      actions: writable && !locked ? [editAvailability(selectedDate, helper)] : undefined,
    };
  }
  let deleted = false;
  return {
    title: helper.name,
    description: data.assigned.includes(helper.id) ? 'Eingeteilt' : 'Noch nicht eingeteilt',
    rows: [
      ...data.days.map(({ date }) => ({
        title: day(date),
        subtitle: helper.availability[date]?.join(', ') || 'Nicht verfügbar',
        open: () => helperDetail(id, date),
      })),
      ...detailRow('Bemerkungen', helper.notes),
      ...detailRow('Bevorzugt zu Familien mit', helper.positiveTags.join(', ')),
      ...detailRow('Nicht zu Familien mit', helper.negativeTags.join(', ')),
    ],
    actions: writable ? [
      editProfile(helper),
      ...(!data.assigned.includes(helper.id) ? [{
        label: 'Helfende Person entfernen',
        confirm: `„${helper.name}“ aus der Liste entfernen?`,
        run: async () => {
          await request(`${path}/${encodeURIComponent(helper.id)}`, { method: 'DELETE', etag: helper.etag });
          deleted = true;
          return 'Helfende Person entfernt.';
        },
      }] : []),
    ] : undefined,
    reload: () => deleted ? nikolausHelfende() : helperDetail(id),
    empty: 'Keine Besuchstage eingerichtet',
  };
}

async function assignments(): Promise<Section> {
  const data = await request<StaffNikolausEinteilungData>(`${nikolausRoot}/einteilung`);
  const people = new Map(data.persons.map((person) => [person.id, person.name]));
  return {
    title: 'Einteilung',
    rows: data.days.map(({ date, teams }) => ({
      title: day(date),
      subtitle: count(data.rows.filter((row) => row.date === date).length, 'besetzter Posten', 'besetzte Posten'),
      open: async () => ({
        title: day(date),
        rows: [...teams, 'Küche'].map((team): Row => ({
          title: team === 'Küche' ? team : `Team ${team}`,
          subtitle: data.teamNames?.[date]?.[team],
          detail: data.rows.filter((row) => row.date === date && row.team === team)
            .map((row) => join([row.role, people.get(row.personId)])).join('\n') || 'Unbesetzt',
        })),
      }),
    })),
    empty: 'Keine Besuchstage eingerichtet',
  };
}

export async function nikolausHelfende(): Promise<Section> {
  const [data, status] = await Promise.all([loadHelpers(), nikolausStatus()]);
  return {
    rows: [
      { title: 'Einteilung ansehen', open: assignments },
      ...data.persons.map((helper) => ({
        title: helper.name,
        subtitle: join([
          count(Object.keys(helper.availability).length, 'Tag verfügbar', 'Tage verfügbar'),
          data.assigned.includes(helper.id) ? 'Eingeteilt' : '',
        ]),
        open: () => helperDetail(helper.id),
      })),
    ],
    actions: status.staffActive && !status.maintenance ? [editProfile()] : undefined,
  };
}
