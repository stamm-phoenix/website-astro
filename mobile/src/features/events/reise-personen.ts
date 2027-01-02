import type { ReiseGast, ReisePerson, ReiseRolle, ReiseTagebuch } from 'api/lib/reisetagebuch-model';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { join, timestamp } from './labels';

export const roles: Record<ReiseRolle, string> = {
  besitzer: 'Besitzer*in', autor: 'Co-Autor*in', besucher: 'Besucher*in',
};

const roleChoices = Object.entries(roles).map(([value, label]) => ({ value, label }));

function roleAction(path: string, person: ReisePerson): Action {
  return {
    label: 'Rolle ändern',
    fields: [{ key: 'rolle', label: 'Rolle', required: true, choices: roleChoices, initial: person.rolle }],
    run: async ({ rolle }) => {
      await request(`${path}/personen/${person.id}`, { method: 'PATCH', body: { rolle } });
      return 'Rolle geändert.';
    },
  };
}

function guestRow(path: string, guest: ReiseGast, owner: boolean): Row {
  const approved = guest.status === 'freigegeben';
  const label = approved ? 'Zugang entfernen' : 'Anfrage ablehnen';
  return {
    title: guest.name,
    subtitle: approved ? 'Freigegeben' : 'Angefragt',
    detail: owner ? join([guest.email, guest.zuletztDa ? `Zuletzt da · ${timestamp(guest.zuletztDa)}` : '']) : undefined,
    actions: owner ? [{
      label: approved ? 'Zugangslink erneut senden' : 'Zugang freigeben',
      confirm: approved ? `Zugangslink erneut an ${guest.name} senden?` : `${guest.name} den Zugang freigeben und per E-Mail informieren?`,
      run: async () => {
        const { mailGesendet } = await request<{ mailGesendet: boolean }>(`${path}/gaeste/${guest.id}`, {
          method: 'POST', body: { aktion: approved ? 'erneut-senden' : 'freigeben' },
        });
        if (!mailGesendet) return approved
          ? 'Die E-Mail konnte nicht gesendet werden.'
          : 'Zugang freigegeben. Die E-Mail konnte nicht gesendet werden.';
        return approved ? 'Zugangslink gesendet.' : 'Zugang freigegeben und Zugangslink gesendet.';
      },
    }, {
      label,
      confirm: approved ? `Zugang von ${guest.name} entfernen?` : `Anfrage von ${guest.name} ablehnen?`,
      run: async () => {
        await request(`${path}/gaeste/${guest.id}`, { method: 'DELETE' });
        return approved ? 'Zugang entfernt.' : 'Anfrage abgelehnt.';
      },
    }] : undefined,
  };
}

function guestLinkRow(path: string, guestLink: NonNullable<ReiseTagebuch['gastLink']>): Row {
  return {
    title: 'Einladungslink für Gäste',
    subtitle: guestLink.link ? 'Aktiv' : 'Inaktiv',
    actions: [{
      label: guestLink.link ? 'Einladungslink erneuern' : 'Einladungslink erstellen',
      confirm: guestLink.link ? 'Einladungslink erneuern? Der bisherige Einladungslink wird ungültig.' : undefined,
      run: async () => {
        await request(`${path}/gastlink`, { method: 'PATCH', body: { link: 'neu' } });
        return 'Einladungslink gespeichert.';
      },
    }, ...(guestLink.link ? [{
      label: 'Einladungslink ausschalten',
      confirm: 'Einladungslink ausschalten? Gäste können darüber keinen Zugang mehr anfragen.',
      run: async () => {
        await request(`${path}/gastlink`, { method: 'PATCH', body: { link: 'aus' } });
        return 'Einladungslink ausgeschaltet.';
      },
    }] : []), {
      label: guestLink.autoFreigabe ? 'Automatische Freigabe ausschalten' : 'Automatische Freigabe einschalten',
      confirm: guestLink.autoFreigabe ? undefined : 'Neue Gastanfragen automatisch freigeben?',
      run: async () => {
        await request(`${path}/gastlink`, { method: 'PATCH', body: { autoFreigabe: !guestLink.autoFreigabe } });
        return 'Automatische Freigabe gespeichert.';
      },
    }],
  };
}

export async function diaryPeople(path: string): Promise<Section> {
  const diary = await request<ReiseTagebuch>(path);
  const owner = diary.rolle === 'besitzer';
  const rows = diary.personen.map((person): Row => ({
    title: person.name,
    subtitle: roles[person.rolle] + (person.login === diary.login ? ' · Du' : ''),
    actions: owner && !(person.rolle === 'besitzer' && diary.personen.filter(({ rolle }) => rolle === 'besitzer').length === 1)
      ? [roleAction(path, person), ...(person.login === diary.login ? [] : [{
        label: 'Zugang entfernen',
        confirm: `Zugang von ${person.name} entfernen?`,
        run: async () => {
          await request(`${path}/personen/${person.id}`, { method: 'DELETE' });
          return 'Zugang entfernt.';
        },
      }])] : undefined,
  }));
  rows.push(...diary.gaeste.map((guest) => guestRow(path, guest, owner)));
  if (owner && diary.gastLink) rows.push(guestLinkRow(path, diary.gastLink));
  return {
    title: 'Personen',
    rows,
    actions: owner ? [{
      label: 'Leitende hinzufügen',
      run: () => directory(path),
    }] : undefined,
  };
}


async function directory(path: string): Promise<Section> {
  const [diary, { konten }] = await Promise.all([
    request<ReiseTagebuch>(path),
    request<{ konten: { login: string; name: string }[] }>(`${path}/personen`),
  ]);
  const existing = new Set(diary.personen.map(({ login }) => login.toLowerCase()));
  return {
    title: 'Leitende hinzufügen',
    reload: () => directory(path),
    empty: 'Alle verfügbaren Leitenden haben bereits Zugang.',
    rows: konten.filter(({ login }) => !existing.has(login.toLowerCase())).map((konto) => ({
      title: konto.name,
      subtitle: konto.login,
      actions: [{
        label: 'Zugang geben',
        fields: [{ key: 'rolle', label: 'Rolle', choices: roleChoices, required: true, initial: 'besucher' }],
        run: async ({ rolle }) => {
          await request(`${path}/personen`, { method: 'POST', body: { ...konto, rolle } });
          return 'Zugang erteilt.';
        },
      }],
    })),
  };
}
