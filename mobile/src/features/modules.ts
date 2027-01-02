import type { ComponentType } from 'react';
import type { Modules } from './model';

// JavaScript runs on the main thread. Evaluating an area before it is needed delays the first
// frame, so import() keeps its module bodies, parsers and Intl formatters out of app launch.
const areas = {
  events: () => import('./events'),
  money: () => import('./money'),
  office: () => import('./office'),
  people: () => import('./people'),
  supplies: () => import('./supplies'),
};

const slugs: Record<keyof typeof areas, string[]> = {
  events: [
    'aktionen', 'aktionen/fahrten', 'fotos', 'reisetagebuch', 'nikolaus', 'nikolaus-dispo',
    'nikolaus-fahrt', 'nikolaus-helfende', 'nikolaus-steuerung',
  ],
  money: ['belege', 'eigenbeleg', 'abrechnung', 'beitraege', 'kostenstellen', 'sphaeren'],
  office: [
    'protokolle', 'abstimmungen', 'email', 'redaktion', 'blog', 'downloads', 'fragen-und-antworten',
    'problemmeldungen',
  ],
  people: [
    'anwesenheit', 'gruppenstunden', 'gruppenstunden-hinweise', 'schnupperanfragen', 'mitglieder',
    'personen', 'leitende', 'nami-abgleich',
  ],
  supplies: [
    'essensplanungen', 'essensplanung-steuerung', 'essensplanung-zutaten', 'verleih', 'inventur',
    'sammelbestellungen',
  ],
};

export function modules(userId: string, login: string): Modules {
  const load: Record<keyof typeof areas, () => Promise<Modules>> = {
    events: async () => (await areas.events()).events(userId),
    money: async () => (await areas.money()).money(userId),
    office: async () => (await areas.office()).office(userId, login),
    people: async () => (await areas.people()).people(userId),
    supplies: async () => (await areas.supplies()).supplies(userId),
  };
  const views: Modules = {};
  for (const area of Object.keys(slugs) as (keyof typeof areas)[]) {
    for (const slug of slugs[area]) views[slug] = async () => (await load[area]())[slug]();
  }
  return views;
}

export type Screen = ComponentType<{ userId: string }>;

const screenImports: Record<string, () => Promise<Screen>> = {
  aufgaben: async () => (await import('./tasks/TasksScreen')).TasksScreen,
  'qr-code': async () => (await import('./QrScreen')).QrScreen,
};

/** Areas with their own screen. A preloaded one renders in the same frame as the navigation. */
export const screens = new Map<string, Screen>();

export function hasScreen(slug: string): boolean {
  return slug in screenImports;
}

export async function loadScreen(slug: string): Promise<Screen> {
  const screen = await screenImports[slug]();
  screens.set(slug, screen);
  return screen;
}

/** Evaluates one area per timer, so that native animations keep running in between. */
export function preloadFeatures(
  pending: (() => Promise<unknown>)[] = [
    ...Object.values(areas), ...Object.keys(screenImports).map((slug) => () => loadScreen(slug)),
  ],
): void {
  const [load, ...rest] = pending;
  if (!load) return;
  setTimeout(() => {
    // A failed area reports its error when someone opens it.
    void load().catch(() => undefined).then(() => preloadFeatures(rest));
  }, 50);
}
