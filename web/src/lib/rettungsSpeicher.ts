/** Tab-local drafts, including the two earlier storage formats. */
import { authStore, fetchPrincipal } from './authStore.svelte';
import type { GeretteterWert, RescueDependency } from './geretteteEingaben';
import { LEGACY_RESCUE_KEY, RESCUE_KEY, RESCUE_PREFIX } from './staffStorageKeys';

/** Fired when the kept input was taken or deleted. */
export const RESCUE_EVENT = 'phoenix:gerettete-eingaben';
const MAX_AGE_MS = 60 * 60 * 1000;

interface Rettung {
  owner?: string;
  savedAt: number;
  path: string;
  /** The record being edited, from `EditDialog`'s `rescueKey`, e.g. `frage:12`. */
  record: string;
  /** The dialog title when it opened, to name the form in the hint. */
  dialog: string;
  /** Original version, or visible starting values for a new/unversioned record. */
  opening: string;
  fields: GeretteterWert[];
  dependencies?: RescueDependency[];
}

function isRettung(value: unknown): value is Rettung {
  if (typeof value !== 'object' || value === null) return false;
  const { owner, savedAt, path, record, dialog, opening, fields, dependencies } = value as Record<
    string,
    unknown
  >;
  return (
    (owner === undefined || typeof owner === 'string') &&
    typeof savedAt === 'number' &&
    typeof path === 'string' &&
    typeof record === 'string' &&
    typeof dialog === 'string' &&
    typeof opening === 'string' &&
    (dependencies === undefined ||
      (Array.isArray(dependencies) &&
        dependencies.every((entry: unknown) => {
          if (typeof entry !== 'object' || entry === null) return false;
          const { key, version } = entry as Record<string, unknown>;
          return typeof key === 'string' && typeof version === 'string';
        }))) &&
    Array.isArray(fields) &&
    fields.every((field: unknown) => {
      if (typeof field !== 'object' || field === null) return false;
      const { key, kind, value: kept, format, display } = field as Record<string, unknown>;
      return (
        typeof key === 'string' &&
        (kind === 'value' || kind === 'checked' || kind === 'editor' || kind === 'custom') &&
        typeof kept === 'string' &&
        (display === undefined || typeof display === 'string') &&
        (format === undefined || format === 'html' || format === 'markdown')
      );
    })
  );
}

interface StoredRescue {
  key: string;
  raw: string;
  draft: Rettung;
}

export function rescuePath(): string {
  return `${location.pathname}${location.search}`;
}

function rescueOwner(): string | null {
  const principal = authStore.principal;
  if (!principal?.identityProvider?.trim() || !principal.userId?.trim()) return null;
  return JSON.stringify([principal.identityProvider, principal.userId]);
}

function draftKey(owner: string, { path, record }: Rettung): string {
  return RESCUE_PREFIX + JSON.stringify([owner, path, record]);
}

export function saveRescue(draft: Rettung): boolean {
  const owner = rescueOwner();
  if (!owner) return false;
  try {
    sessionStorage.setItem(draftKey(owner, draft), JSON.stringify({ ...draft, owner }));
    return true;
  } catch {
    return false;
  }
}

function storedRescue(now: number, key: string): StoredRescue | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const draft: unknown = JSON.parse(raw);
    if (isRettung(draft) && now - draft.savedAt <= MAX_AGE_MS) return { key, raw, draft };
    sessionStorage.removeItem(key);
  } catch {
    /* Storage unavailable or damaged. */
  }
  return null;
}

/** Snapshot keys before looking up or removing their values. */
function rescueKeys(): string[] {
  try {
    return Array.from({ length: sessionStorage.length }, (_, index) =>
      sessionStorage.key(index)
    ).filter((key): key is string => key !== null && key.startsWith(RESCUE_PREFIX));
  } catch {
    return [];
  }
}

function forPage(now: number): StoredRescue[] {
  return [...rescueKeys(), RESCUE_KEY]
    .map((key) => storedRescue(now, key))
    .filter((entry): entry is StoredRescue => !!entry && entry.draft.path === rescuePath())
    .sort((a, b) => b.draft.savedAt - a.draft.savedAt);
}

function owned(now: number, record?: string): StoredRescue[] {
  const owner = rescueOwner();
  return forPage(now).filter(
    ({ draft }) =>
      owner && draft.owner === owner && (record === undefined || draft.record === record)
  );
}

export function rescueOnPage(now: number, record?: string): Rettung | undefined {
  return owned(now, record)[0]?.draft;
}

export function rescuedDialog(now: number): string | null {
  return rescueNoticeOnPage(now)?.dialog ?? null;
}

/** Binds a confirmation to the bytes displayed when it was opened. */
export function rescueNoticeOnPage(now: number): { dialog: string; dismiss: () => void } | null {
  const entry = owned(now)[0];
  if (!entry) return null;
  return { dialog: entry.draft.dialog, dismiss: () => remove([entry]) };
}

export function hasLegacyRescue(now: number): boolean {
  return storedRescue(now, LEGACY_RESCUE_KEY) !== null;
}

export async function awaitRescueAccount(): Promise<boolean> {
  if (rescueOwner() || forPage(Date.now()).length === 0) return true;
  await fetchPrincipal();
  return rescueOwner() !== null;
}

function remove(entries: StoredRescue[]): void {
  if (entries.length === 0) return;
  try {
    for (const { key, raw, draft } of entries) {
      if (draft.owner !== undefined && draft.owner !== rescueOwner()) continue;
      if (sessionStorage.getItem(key) === raw) sessionStorage.removeItem(key);
    }
  } catch {
    /* Storage unavailable. */
  }
  window.dispatchEvent(new Event(RESCUE_EVENT));
}

/** The hint dismisses the latest draft. A dialog dismisses only its own record. */
export function forgetRescue(record?: string): void {
  const entries = owned(Date.now(), record);
  const target = entries[0]?.draft.record;
  remove(entries.filter(({ draft }) => draft.record === target));
}

interface Recoverable<T> {
  value: T;
  consume: () => void;
}

function readValue<T>(
  entries: StoredRescue[],
  field: string,
  decode: (stored: string) => T | null
): Recoverable<T> | null {
  const owner = rescueOwner();
  for (const [index, entry] of entries.entries()) {
    const kept = entry.draft.fields.find((item) => item.key === field && item.kind === 'custom');
    if (!kept) continue;
    try {
      const value = decode(kept.value);
      if (value !== null) {
        return {
          value,
          consume: () => {
            if (owner && owner === rescueOwner()) remove(entries.slice(index));
          },
        };
      }
    } catch {
      // The next copy may still be readable.
    }
  }
  return null;
}

export function readRescueValue<T>(
  record: string,
  opening: string | null,
  now: number,
  field: string,
  decode: (stored: string) => T | null
): Recoverable<T> | null {
  const entries = owned(now, record).filter(
    ({ draft }) => opening === null || draft.opening === opening
  );
  return readValue(entries, field, decode);
}

/** The old personal Abrechnung already encoded the AAD account and Aktion in its record. */
export function findAbrechnungRescue<T>(
  eventId: string,
  userId: string,
  now: number,
  decode: (stored: string) => T | null
): Recoverable<T> | null {
  const principal = authStore.principal;
  if (principal?.identityProvider !== 'aad' || principal.userId !== userId) return null;
  if (!/^evt_[A-Za-z0-9]+$/.test(eventId)) return null;
  const record = `abrechnung:${userId}:${eventId}`;
  const entries = owned(now, record);
  const old = storedRescue(now, LEGACY_RESCUE_KEY);
  if (
    old &&
    old.draft.owner === undefined &&
    old.draft.record === record &&
    old.draft.path === rescuePath()
  ) {
    entries.push(old);
    entries.sort((a, b) => b.draft.savedAt - a.draft.savedAt);
  }
  return readValue(entries, 'Abrechnung#custom', decode);
}
