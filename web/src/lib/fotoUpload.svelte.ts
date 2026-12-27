import {
  type FotoUploadItem,
  type FotoTargetRequest,
  fotoUpload,
  fotoUploadDraft,
} from './fotoUploadState.svelte';
import {
  PARALLEL_FILES,
  MAX_RESTARTS,
  NO_CONNECTION,
  SessionLostError,
  NameTakenError,
} from './fotoUploadTransport';
import { callApi, sendFile } from './fotoUploadVerbindung.svelte';
import type { Run } from './fotoUploadVerbindung.svelte';
import type { FotoTarget } from './types/staff';
import { ApiError, errorMessage, sendApi } from './api';
import { startKeepAwake, stopKeepAwake } from './fotoUploadKeepAwake';
import { isActive } from './fotoUploadState.svelte';
import { forgetFotoFolder } from './fotoOrdnerStore.svelte';

import { uploadName } from './fotoAuswahl';
import { fotoNameCandidates, numberedName } from './fotoPfade';
import type { FotoUploadSession } from '../../../api/lib/fotos-model';

/**
 * Upload of many photos and videos into the photo library. The API creates the folder and an
 * upload session per file; the browser then sends each file in parts directly to SharePoint.
 * Lost connections are waited out and the file continues where SharePoint stopped receiving,
 * so a train tunnel or a switch between mobile data and Wi-Fi loses nothing. Closing the tab
 * ends the upload; files that arrived completely stay in SharePoint.
 */

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- the files themselves, never rendered
const files = new Map<number, File>();
let nextId = 1;
let run: Run | null = null;

/** Starts the upload of the files into the target; the folder is created if missing. */
export function startFotoUpload(selected: File[], request: FotoTargetRequest, label: string): void {
  if (isActive()) return;
  files.clear();
  // Files of the same name get numbers, so they do not claim the same name in SharePoint
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this function
  const taken = new Set<string>();
  fotoUpload.items = selected.map((file, index) => {
    const id = nextId++;
    files.set(id, file);
    let name = uploadName(file, index);
    for (let number = 1; taken.has(name.toLowerCase()); number++) {
      name = numberedName(uploadName(file, index), number);
    }
    taken.add(name.toLowerCase());
    return {
      id,
      name,
      size: file.size,
      status: 'waiting' as const,
      sent: 0,
      error: null,
    };
  });
  fotoUpload.label = label;
  fotoUpload.target = null;
  fotoUpload.notified = null;
  void begin({ controller: new AbortController(), request });
}

/** Names of the files this upload brought into the folder that the leaders were not told about. */
export function unnotifiedFotoNames(): string[] {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this function
  const told = new Set(fotoUpload.notified?.names ?? []);
  return fotoUpload.items
    .filter((item) => item.status === 'done' && !told.has(item.name))
    .map((item) => item.name);
}

/** Tries the failed files again (or the preparation of the folder, if that failed). */
export function retryFotoUpload(): void {
  if (isActive() || !run) return;
  for (const item of fotoUpload.items) {
    if (item.status === 'failed') {
      item.status = 'waiting';
      item.error = null;
      item.sent = 0;
    }
  }
  void begin({ controller: new AbortController(), request: run.request });
}

/** Stops the upload; files that arrived completely stay in SharePoint. */
export function cancelFotoUpload(): void {
  run?.controller.abort();
}

/**
 * Clears a finished or cancelled upload for the next one. With `keepSelection` the files that did
 * not arrive stay in the form, e.g. to correct the target after the folder could not be created.
 */
export function resetFotoUpload({ keepSelection = false } = {}): void {
  if (isActive()) return;
  if (keepSelection) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this function
    const arrived = new Set(
      fotoUpload.items
        .filter((item) => item.status === 'done' || item.status === 'skipped')
        .map((item) => files.get(item.id))
    );
    fotoUploadDraft.files = fotoUploadDraft.files.filter((file) => !arrived.has(file));
  } else fotoUploadDraft.files = [];
  files.clear();
  run = null;
  fotoUpload.phase = 'idle';
  fotoUpload.items = [];
  fotoUpload.target = null;
  fotoUpload.error = null;
  fotoUpload.label = '';
  fotoUpload.notified = null;
}

async function begin(next: Run): Promise<void> {
  run = next;
  const { signal } = next.controller;
  fotoUpload.error = null;
  fotoUpload.bytesPerSecond = null;
  fotoUpload.waits = { offline: 0, login: 0, retry: 0 };
  startKeepAwake();

  try {
    if (!fotoUpload.target) {
      fotoUpload.phase = 'preparing';
      fotoUpload.target = await callApi(next, () =>
        sendApi<FotoTarget>('POST', '/intern/fotos/ziel', next.request, { signal })
      );
    }
    fotoUpload.phase = 'running';
    const waiting = fotoUpload.items.filter((item) => item.status === 'waiting').values();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- shared only by this run's workers
    const nameCounts = new Map<string, number>();
    for (const item of fotoUpload.items) {
      const name = item.name.toLowerCase();
      nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    }
    await Promise.all(
      Array.from({ length: PARALLEL_FILES }, () => worker(next, waiting, nameCounts))
    );
    fotoUpload.phase = signal.aborted ? 'cancelled' : 'finished';
    // The photo view shows the new files next time, also if it was open meanwhile
    if (fotoUpload.target) forgetFotoFolder(fotoUpload.target.path);
  } catch (error: unknown) {
    if (signal.aborted) {
      fotoUpload.phase = 'cancelled';
    } else {
      fotoUpload.phase = 'error';
      fotoUpload.error = errorMessage(
        error,
        'Der Ordner für die Fotos konnte nicht angelegt werden. Es wurde noch nichts hochgeladen. Tippe auf „Erneut versuchen“.'
      );
    }
  } finally {
    stopKeepAwake();
  }
}

async function worker(
  current: Run,
  waiting: ArrayIterator<FotoUploadItem>,
  nameCounts: Map<string, number>
): Promise<void> {
  const { signal } = current.controller;
  for (;;) {
    if (signal.aborted) return;
    const entry = waiting.next();
    if (entry.done) return;
    const item = entry.value;
    item.status = 'uploading';
    try {
      await uploadItem(current, item, nameCounts);
    } catch (error: unknown) {
      if (signal.aborted) {
        item.status = 'waiting';
        item.sent = 0;
        return;
      }
      item.status = 'failed';
      item.sent = 0;
      item.error =
        error instanceof ApiError
          ? errorMessage(error, NO_CONNECTION)
          : error instanceof Error && error.message.startsWith('SharePoint')
            ? error.message
            : NO_CONNECTION;
    }
  }
}

async function uploadItem(
  current: Run,
  item: FotoUploadItem,
  nameCounts: Map<string, number>
): Promise<void> {
  const file = files.get(item.id);
  const target = fotoUpload.target;
  if (!file || !target) throw new Error('Missing file');
  let newName = false;
  for (let restart = 0; ; restart++) {
    // Names of the other files of this upload, also of those not arrived yet, are never taken
    // over: a file of the same name and size there is another photo, not this one
    const ownName = item.name.toLowerCase();
    const reserved = fotoNameCandidates(item.name).filter((candidate) => {
      const name = candidate.toLowerCase();
      return (nameCounts.get(name) ?? 0) > (name === ownName ? 1 : 0);
    });
    const session = await callApi(current, () =>
      sendApi<FotoUploadSession>(
        'POST',
        '/intern/fotos/upload',
        {
          pfad: target.path,
          name: item.name,
          size: item.size,
          ...(newName ? { neu: true } : {}),
          ...(reserved.length ? { belegt: reserved } : {}),
        },
        { signal: current.controller.signal }
      )
    );
    newName = false;
    // A taken name gets a free one; keeping it lets a restart find the file it already sent
    const assignedName = session.name.toLowerCase();
    if (assignedName !== ownName) {
      const count = nameCounts.get(ownName) ?? 1;
      if (count === 1) nameCounts.delete(ownName);
      else nameCounts.set(ownName, count - 1);
      nameCounts.set(assignedName, (nameCounts.get(assignedName) ?? 0) + 1);
    }
    item.name = session.name;
    if (session.exists) {
      item.sent = item.size;
      // After a lost session the file found is the one just sent
      item.status = restart > 0 ? 'done' : 'skipped';
      return;
    }
    try {
      await sendFile(current, item, file, session.uploadUrl);
      item.sent = item.size;
      item.status = 'done';
      return;
    } catch (error: unknown) {
      if (!(error instanceof SessionLostError) || restart >= MAX_RESTARTS) throw error;
      // The file found under the name now is someone else's
      newName = error instanceof NameTakenError;
    }
  }
}
