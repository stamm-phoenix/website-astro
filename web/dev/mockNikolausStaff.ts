/** Nikolausdienst in the Leitendenbereich: bookings, Dispo, Fahrt, helpers, Einteilung. */
import type {
  StaffNikolausDispoRow,
  StaffNikolausEinteilungRow,
} from '../src/lib/types/nikolausStaff';
import {
  bookings,
  createBooking,
  deleteHelper,
  dispoData,
  dispoVersion,
  dispoRows,
  einteilungData,
  einteilungRows,
  einteilungVersion,
  fahrtData,
  geocode,
  helfendeData,
  routePaths,
  saveDispo,
  saveEinteilung,
  setVisited,
  slotExists,
  staffOverview,
  stufenSuggestions,
  toStaff,
  upsertHelper,
  DAYS,
  MOCK_NIKOLAUS_SETTINGS,
  deleteSteuerungData,
  saveSteuerung,
  steuerungEtag,
  steuerungView,
} from './mock-data/nikolaus';
import type { NikolausSettings } from '../src/lib/nikolausConfig';
import {
  getNikolausSlots,
  getNikolausTeams,
  validateNikolausDetails,
} from '../src/lib/nikolausConfig';
import {
  describeDetailChanges,
  isVisitDayOver,
  toStaffDetailsErrors,
} from '../src/lib/nikolausStaffDetails';
import { MOCK_NOW, newEtag } from './mock-data/util';
import { dayLocks } from './mock-data/nikolaus-day-lock';
import { teamNames } from './mock-data/nikolaus-team-names';
import { TEAM_NAME_MAX } from '../src/lib/nikolausTeamName';
import { error, json, noContent, notFound, route, str, strings } from './mockCore';
import { live, mockLiveQuelle } from './mockLive';
import type { MockRequest } from './mockCore';

// ---------------------------------------------------------------------------------------------
// Nikolaus (Leitendenbereich)

function bookingById(id: string): (typeof bookings)[number] | undefined {
  return bookings.find((b) => b.id === id);
}

function readDay(req: MockRequest): string | null {
  const date = req.query.get('date') ?? '';
  return DAYS.includes(date) ? date : null;
}

route('GET', '/api/intern/nikolaus/bookings', () => json(staffOverview()));

route('GET', '/api/intern/nikolaus/status', () =>
  json({
    staffActive: MOCK_NIKOLAUS_SETTINGS.staffActive,
    maintenance: MOCK_NIKOLAUS_SETTINGS.maintenance,
    deleteBy: null,
    deletionDue: false,
  })
);

route('GET', '/api/intern/nikolaus/steuerung', () => json(steuerungView()));

route('POST', '/api/intern/nikolaus/steuerung/adresse', () =>
  json({
    places: [
      { label: 'Hauptstraße 1, 85635 Höhenkirchen-Siegertsbrunn', lat: 47.9, lon: 11.71 },
      { label: 'Hauptstraße 1, 85598 Baldham', lat: 48.0, lon: 11.82 },
    ],
  })
);

/** Slots with more active bookings than the settings have teams. */
function overbooked(settings: NikolausSettings): { key: string; excess: number; text: string }[] {
  return getNikolausSlots(settings).flatMap((slot) => {
    const count = bookings.filter(
      (b) => b.slotKey === slot.key && (b.status === 'confirmed' || b.status === 'pending')
    ).length;
    return count > slot.capacity
      ? [
          {
            key: slot.key,
            excess: count - slot.capacity,
            text: `${slot.date}, ${slot.time} Uhr: ${count} Anmeldungen, aber nur ${slot.capacity} Team(s).`,
          },
        ]
      : [];
  });
}

route('PUT', '/api/intern/pflege/nikolaus-steuerung', (req) => {
  const body = req.json ?? {};
  if (body.etag !== steuerungEtag())
    return error(409, 'CONFLICT', 'Die Einstellungen wurden inzwischen geändert.');
  const settings = body.settings as NikolausSettings;
  // Like the API: new or worse overbookings are refused unless exactly these are accepted
  const known = new Map(
    overbooked(steuerungView().settings).map((conflict) => [conflict.key, conflict.excess])
  );
  const conflicts = overbooked(settings)
    .filter((conflict) => conflict.excess > (known.get(conflict.key) ?? 0))
    .map((conflict) => conflict.text);
  const accepted = Array.isArray(body.acceptConflicts) ? body.acceptConflicts : [];
  if (conflicts.some((conflict) => !accepted.includes(conflict))) {
    return json(
      {
        error: 'SETTINGS_CONFLICT',
        code: 'SETTINGS_CONFLICT',
        message: 'Die Einstellungen passen nicht zu vorhandenen Anmeldungen oder Planungen.',
        fields: { conflicts: conflicts.join('\n') },
      },
      409
    );
  }
  saveSteuerung(settings, 'mock@stamm-phoenix.de');
  return json({
    ...steuerungView(),
    acceptedConflicts: conflicts,
    clearUp: { bookings: conflicts.length > 0, plans: false },
  });
});

route('POST', '/api/intern/pflege/nikolaus-steuerung/loeschen', (req) => {
  const body = req.json ?? {};
  const scope = body.scope === 'helpers' ? 'helpers' : 'bookings';
  const expected = steuerungView().confirmations[scope];
  if (body.confirmation !== expected) {
    return json(
      {
        error: 'INVALID',
        code: 'INVALID',
        message: 'Die Eingaben sind unvollständig oder ungültig.',
        fields: { confirmation: `Bitte zur Bestätigung „${expected}“ eintippen.` },
      },
      400
    );
  }
  deleteSteuerungData(scope, 'mock@stamm-phoenix.de');
  return json({ scope, deleted: {}, view: steuerungView() });
});

route('POST', '/api/intern/nikolaus/bookings/new', (req) => {
  const input = req.json?.details;
  const { details, errors } = validateNikolausDetails(
    input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  );
  const slotKey = str(req.json?.slotKey);
  const fields: Record<string, string> = { ...toStaffDetailsErrors(errors) } as Record<
    string,
    string
  >;
  if (!slotExists(slotKey) || Date.parse(`${slotKey}:00`) <= MOCK_NOW)
    fields.slotKey = 'Bitte einen kommenden Termin auswählen.';
  if (!details || fields.slotKey)
    return error(400, 'INVALID', 'Die Eingaben sind unvollständig oder ungültig.', fields);
  // Like the API
  if (dayLocks.has(slotKey.slice(0, 10)))
    return error(
      409,
      'DAY_LOCKED',
      'Der Tag ist gesperrt, weil er fertig geplant ist. Der Termin wurde nicht eingetragen. Entsperre den Tag in der Dispo, trag den Termin ein und sperre ihn danach wieder.'
    );
  const active = (b: (typeof bookings)[number]) =>
    b.status === 'confirmed' || b.status === 'pending';
  if (bookings.some((b) => active(b) && b.email.toLowerCase() === details.email.toLowerCase()))
    return error(400, 'INVALID', 'Die Eingaben sind unvollständig oder ungültig.', {
      email: 'Für diese E-Mail-Adresse gibt es schon einen Termin.',
    });
  const slot = staffOverview().slots.find((s) => s.key === slotKey);
  if (slot && slot.taken >= slot.capacity)
    return error(
      409,
      'SLOT_FULL',
      'Zu dieser Uhrzeit ist kein Team mehr frei. Der Termin wurde nicht eingetragen. Wähl eine andere Uhrzeit.'
    );
  const booking = createBooking({ ...details, slot: slotKey });
  booking.status = 'confirmed';
  booking.reservedUntil = null;
  booking.confirmedAt = new Date(MOCK_NOW).toISOString();
  return json({
    booking: toStaff(booking),
    mailSent: true,
    linkRequestOpen: MOCK_NIKOLAUS_SETTINGS.publicActive,
  });
});

route('POST', '/api/intern/nikolaus/bookings/:id/message', (req) =>
  bookingById(req.params.id) ? noContent() : notFound()
);

route('POST', '/api/intern/nikolaus/bookings/:id/reschedule', (req) => {
  const booking = bookingById(req.params.id);
  if (!booking) return notFound();
  if (!req.json?.etag || req.json.etag === '*' || req.json.etag !== booking.etag)
    return error(
      409,
      'ALREADY_CHANGED',
      'Ihr Termin wurde inzwischen geändert. Bitte laden Sie die Buchung neu.'
    );
  if (req.json?.fromSlot !== booking.slotKey)
    return error(409, 'ALREADY_CHANGED', 'Die Buchung wurde inzwischen geändert. Bitte neu laden.');
  const target = str(req.json?.toSlot);
  if (!slotExists(target))
    return error(400, 'INVALID', 'Unbekannter Termin.', { toSlot: 'Unbekannter Termin.' });
  booking.slotKey = target;
  booking.changedAt = new Date(MOCK_NOW).toISOString();
  booking.etag = newEtag(`nik-${booking.id}`);
  return json({ id: booking.id, mailSent: true });
});

route('POST', '/api/intern/nikolaus/bookings/:id/details', (req) => {
  const booking = bookingById(req.params.id);
  if (!booking) return notFound();
  const input = req.json?.details;
  const { details, errors } = validateNikolausDetails(
    input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  );
  if (!details)
    return error(
      400,
      'INVALID',
      'Die Eingaben sind unvollständig oder ungültig.',
      toStaffDetailsErrors(errors) as Record<string, string>
    );
  if (!req.json?.etag || req.json.etag === '*' || req.json.etag !== booking.etag)
    return error(
      409,
      'CONFLICT',
      'Der Eintrag wurde inzwischen geändert. Bitte lade die Seite neu und versuche es noch einmal.'
    );
  if (booking.status !== 'pending' && booking.status !== 'confirmed')
    return error(
      400,
      'NOT_ACTIVE',
      'Nur bestätigte oder ausstehende Buchungen können geändert werden.'
    );
  // Like the API; the details hide the button then
  if (isVisitDayOver(booking.slotKey))
    return error(
      400,
      'VISIT_OVER',
      'Der Besuchstag ist vorbei. Die Angaben lassen sich nicht mehr ändern.'
    );
  const email = details.email.toLowerCase();
  if (
    email !== booking.email.toLowerCase() &&
    bookings.some(
      (b) =>
        b.id !== booking.id &&
        (b.status === 'pending' || b.status === 'confirmed') &&
        b.email.toLowerCase() === email
    )
  )
    return error(400, 'INVALID', 'Die Eingaben sind unvollständig oder ungültig.', {
      email: 'Für diese E-Mail-Adresse gibt es schon einen anderen Termin.',
    });
  if (describeDetailChanges(booking, details).length === 0)
    return error(400, 'UNCHANGED', 'Du hast nichts geändert.');
  const moved =
    details.street !== booking.street ||
    details.postalCode !== booking.postalCode ||
    details.city !== booking.city;
  const previousEmail = booking.email;
  Object.assign(booking, details);
  if (moved) booking.location = geocode(details.street, details.postalCode, details.city);
  booking.changedAt = new Date(MOCK_NOW).toISOString();
  booking.etag = newEtag(`nik-${booking.id}`);
  return json({
    booking: { ...booking },
    mailSent: true,
    noticeSent: email !== previousEmail.toLowerCase() ? true : null,
    linkMissing: false,
    linkRequestOpen: true,
  });
});
route('POST', '/api/intern/nikolaus/bookings/:id/cancel', (req) => {
  const booking = bookingById(req.params.id);
  if (!booking) return notFound();
  if (!req.json?.etag || req.json.etag === '*' || req.json.etag !== booking.etag)
    return error(
      409,
      'ALREADY_CHANGED',
      'Ihr Termin wurde inzwischen geändert. Bitte laden Sie die Buchung neu.'
    );
  booking.status = 'cancelled';
  booking.changedAt = new Date(MOCK_NOW).toISOString();
  booking.etag = newEtag(`nik-${booking.id}`);
  return json({ mailSent: true });
});

route('PUT', '/api/intern/pflege/nikolaus-bookings/:id/tags', (req) => {
  const booking = bookingById(req.params.id);
  if (!booking) return notFound();
  if (!req.json?.etag || req.json.etag === '*' || req.json.etag !== booking.etag)
    return error(
      409,
      'ALREADY_CHANGED',
      'Ihr Termin wurde inzwischen geändert. Bitte laden Sie die Buchung neu.'
    );
  booking.internalTags = strings(req.json?.tags);
  booking.etag = newEtag(`nik-${booking.id}`);
  return json({ booking: { ...booking } });
});

route('GET', '/api/intern/nikolaus/dispo', (req) => {
  const date = readDay(req);
  return date ? json(dispoData(date)) : notFound();
});

route('POST', '/api/intern/nikolaus/dispo/routes', (req) => {
  const date = readDay(req);
  if (!date) return notFound();
  const raw = req.json?.routes;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return error(400, 'INVALID', 'Die Routen sind ungültig.');
  const teamRoutes = Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).map(([team, ids]) => [team, strings(ids)])
  );
  return json({ paths: routePaths(teamRoutes) });
});

route('PUT', '/api/intern/pflege/nikolaus-dispo', (req) => {
  const date = readDay(req);
  if (!date) return notFound();
  const body = req.json ?? {};
  const entries = (Array.isArray(body.entries) ? body.entries : []) as Omit<
    StaffNikolausDispoRow,
    'visited' | 'visitedAt'
  >[];
  const current = dispoRows.get(date) ?? [];
  if (dayLocks.has(date)) {
    return error(
      423,
      'LOCKED',
      'Der Tag ist gesperrt, weil er fertig geplant ist. Nichts wurde gespeichert. Entsperre den Tag in der Dispo, wenn du doch noch etwas ändern musst.'
    );
  }
  const slots = new Map(dispoData(date).stops.map((booking) => [booking.id, booking.slotKey]));
  const desired = entries.map((entry) => ({ ...entry, slotKey: slots.get(entry.bookingId) ?? '' }));
  if (str(body.version) !== dispoVersion(current)) {
    if (
      dispoVersion(desired.map((entry) => ({ ...entry, visited: false, visitedAt: '' }))) ===
      dispoVersion(current)
    )
      return json({ rows: current, version: dispoVersion(current) });
    return error(409, 'CONFLICT', 'Die Dispo wurde inzwischen geändert.');
  }
  return json(saveDispo(date, desired));
});

route('PUT', '/api/intern/pflege/nikolaus-teamname', (req) => {
  const date = readDay(req);
  if (!date) return notFound();
  const team = str(req.json?.team);
  if (!getNikolausTeams(date, MOCK_NIKOLAUS_SETTINGS).some((t) => t.name === team)) {
    const message = 'Dieses Team gibt es an diesem Tag nicht. Bitte lade die Seite neu.';
    return error(400, 'INVALID', message, { team: message });
  }
  const name = str(req.json?.name).trim();
  if (name.length > TEAM_NAME_MAX) {
    const message = `Der Name darf höchstens ${TEAM_NAME_MAX} Zeichen haben.`;
    return error(400, 'INVALID', message, { name: message });
  }
  const day = { ...(teamNames.get(date) ?? {}) };
  if (name) day[team] = name;
  else delete day[team];
  teamNames.set(date, day);
  return json({ names: day });
});

route('PUT', '/api/intern/pflege/nikolaus-dispo/sperre', (req) => {
  const date = readDay(req);
  if (!date) return notFound();
  if (req.json?.locked === true) {
    if (str(req.json?.version) !== dispoVersion(dispoRows.get(date) ?? [])) {
      return error(
        423,
        'LOCKED',
        'Die Dispo wurde inzwischen geändert. Der Tag wurde nicht gesperrt. Lade die Dispo neu, prüf sie und sperre den Tag dann.'
      );
    }
    if (!dayLocks.has(date)) dayLocks.set(date, { by: 'Demo', at: new Date().toISOString() });
  } else {
    dayLocks.delete(date);
  }
  return json({ lock: dayLocks.get(date) ?? null });
});

const FAHRT_LIVE = mockLiveQuelle('fahrt', (date) => JSON.stringify(fahrtData(date)));

route(
  'GET',
  '/api/intern/nikolaus/fahrt/ereignisse',
  (req) => {
    const date = readDay(req);
    return date ? live(FAHRT_LIVE, date) : notFound();
  },
  true
);

route('GET', '/api/intern/nikolaus/fahrt', (req) => {
  const date = readDay(req);
  return date ? json(fahrtData(date)) : notFound();
});

route('POST', '/api/intern/pflege/nikolaus-fahrt', (req) => {
  const date = readDay(req);
  if (!date) return notFound();
  try {
    const saved = setVisited(date, str(req.json?.bookingId), req.json?.visited === true, {
      version: str(req.json?.version),
      operationId: str(req.json?.operationId),
    });
    return saved ? json(saved) : notFound();
  } catch {
    return error(409, 'CONFLICT', 'Der Besuch oder die Route wurde inzwischen geändert.');
  }
});

route('GET', '/api/intern/nikolaus/helfende', () => json(helfendeData()));
route('GET', '/api/intern/nikolaus/einteilung', () => json(einteilungData()));

route('POST', '/api/intern/pflege/nikolaus-helfende', (req) => {
  if (!str(req.json?.name).trim())
    return error(400, 'INVALID', 'Bitte gib einen Namen an.', {
      name: 'Bitte gib einen Namen an.',
    });
  return json({ id: upsertHelper(null, req.json ?? {}).id }, 201);
});

route(['PATCH', 'DELETE'], '/api/intern/pflege/nikolaus-helfende/:id', (req) => {
  if (req.method === 'DELETE') {
    const deleted = deleteHelper(req.params.id);
    if (deleted === 'assigned')
      return error(
        409,
        'HELPER_ASSIGNED',
        'Die Person ist schon in einem Team eingeteilt und wurde nicht gelöscht. Wenn sie nicht kann, nimm ihr alle Haken raus, teil in der Einteilung jemand anderen ein und speichere die Einteilung.'
      );
    return deleted === 'deleted' ? noContent() : notFound();
  }
  upsertHelper(req.params.id, req.json ?? {});
  return noContent();
});

route('PUT', '/api/intern/pflege/nikolaus-einteilung', (req) => {
  const body = req.json ?? {};
  const rows = (
    Array.isArray(body.assignments) ? body.assignments : []
  ) as StaffNikolausEinteilungRow[];
  if (str(body.version) !== einteilungVersion(einteilungRows)) {
    if (einteilungVersion(rows) === einteilungVersion(einteilungRows))
      return json({ rows: einteilungRows, version: einteilungVersion(einteilungRows) });
    return error(409, 'CONFLICT', 'Die Einteilung wurde inzwischen geändert.');
  }
  return json(saveEinteilung(rows));
});

route('GET', '/api/intern/nikolaus/stufen-abgleich', () =>
  json({ suggestions: stufenSuggestions })
);

route('POST', '/api/intern/pflege/nikolaus-stufen-abgleich', (req) => {
  const body = req.json ?? {};
  const index = stufenSuggestions.findIndex(
    (s) => s.kind === body.kind && s.targetId === body.targetId && s.stufe === body.stufe
  );
  if (index >= 0) {
    const [suggestion] = stufenSuggestions.splice(index, 1);
    if (body.decision === 'accept' && suggestion.kind === 'booking') {
      const booking = bookingById(suggestion.targetId);
      if (booking && !booking.internalTags.includes(suggestion.stufe))
        booking.internalTags = [...booking.internalTags, suggestion.stufe];
    }
  }
  return noContent();
});
