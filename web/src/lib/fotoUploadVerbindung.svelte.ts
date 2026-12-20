/**
 * What an upload of the photo library does against a bad connection: it sends a file in parts,
 * asks SharePoint where it stands after a failure, and waits out lost connections, server errors
 * and an expired login (`fotoUpload.svelte.ts` starts and ends the uploads).
 */
import { fotoUpload } from './fotoUploadState.svelte';
import type { FotoUploadItem, FotoTargetRequest } from './fotoUploadState.svelte';
import {
  CHUNK_BYTES,
  MAX_ATTEMPTS,
  MAX_WAIT_MS,
  NO_CONNECTION,
  CancelledError,
  SessionLostError,
  NameTakenError,
  type ChunkAnswer,
  expectedOffset,
  isTransientStatus,
  putChunk,
  waitFor,
} from './fotoUploadTransport';
import { HELP_CONTACTS } from './helpContacts';
import { ApiError } from './api';

export interface Run {
  controller: AbortController;
  request: FotoTargetRequest;
}

let resumeLogin: (() => void) | null = null;
let loginWait: Promise<void> | null = null;

/** Continues after a new login in another tab. */
export function continueFotoUpload(): void {
  resumeLogin?.();
}

export async function sendFile(
  current: Run,
  item: FotoUploadItem,
  file: File,
  url: string
): Promise<void> {
  let offset = 0;
  let failures = 0;

  const recover = async (): Promise<void> => {
    failures++;
    if (failures > MAX_ATTEMPTS) throw new Error(NO_CONNECTION);
    await pause(current, failures);
    offset = await sessionOffset(current, url);
    item.sent = offset;
  };

  for (;;) {
    const end = Math.min(offset + CHUNK_BYTES, file.size);
    let answer: ChunkAnswer;
    try {
      answer = await putChunk(current, url, file, offset, end, (loaded) => {
        item.sent = offset + loaded;
      });
    } catch (error: unknown) {
      if (current.controller.signal.aborted) throw new CancelledError();
      if (error instanceof SessionLostError) throw error;
      await recover();
      continue;
    }

    if (answer.status === 200 || answer.status === 201) return;
    // 404: the session is gone; a new one finds the file if it arrived. 409: another file took
    // the name meanwhile; the new session gets the next free name.
    if (answer.status === 404) throw new SessionLostError();
    if (answer.status === 409) throw new NameTakenError();
    if (answer.status === 202) {
      failures = 0;
      offset = expectedOffset(answer.body) ?? end;
      item.sent = offset;
      if (offset < file.size) continue;
      // Everything sent but not completed: ask where SharePoint stands
      await recover();
      continue;
    }
    if (answer.status === 416 || isTransientStatus(answer.status)) {
      await recover();
      continue;
    }
    throw new Error(
      `SharePoint hat „${item.name}“ nicht angenommen (Fehler ${answer.status}). Tippe auf „Erneut versuchen“. Wenn es wieder nicht klappt, schreib an ${HELP_CONTACTS.technik}.`
    );
  }
}

/** Asks SharePoint which byte it expects next, waiting out lost connections. */
async function sessionOffset(current: Run, url: string): Promise<number> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {
        signal: current.controller.signal,
        credentials: 'omit',
        cache: 'no-store',
      });
      if (response.status === 404) throw new SessionLostError();
      if (response.ok) {
        const offset = expectedOffset(await response.json());
        // No range left: completed, but the answer to the last part got lost
        if (offset === null) throw new SessionLostError();
        return offset;
      }
      if (!isTransientStatus(response.status)) throw new SessionLostError();
    } catch (error: unknown) {
      if (current.controller.signal.aborted) throw new CancelledError();
      if (error instanceof SessionLostError) throw error;
    }
    if (attempt > MAX_ATTEMPTS) throw new Error(NO_CONNECTION);
    await pause(current, attempt);
  }
}

/**
 * Calls the API, waiting out lost connections and server errors, and an expired login until
 * the user has logged in again.
 */
export async function callApi<T>(current: Run, call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    if (current.controller.signal.aborted) throw new CancelledError();
    try {
      return await call();
    } catch (error: unknown) {
      if (current.controller.signal.aborted) throw new CancelledError();
      if (error instanceof ApiError && error.status === 401) {
        await waitForLogin(current);
        continue;
      }
      const transient = !(error instanceof ApiError) || isTransientStatus(error.status);
      if (!transient || attempt > MAX_ATTEMPTS) throw error;
      await pause(current, attempt);
    }
  }
}

/** Waits for the connection to come back, or a growing time before the next attempt. */
async function pause(current: Run, attempt: number): Promise<void> {
  const { signal } = current.controller;
  if (!navigator.onLine) {
    fotoUpload.waits.offline++;
    try {
      await waitFor(signal, (resolve) => {
        window.addEventListener('online', resolve, { once: true });
        return () => window.removeEventListener('online', resolve);
      });
    } finally {
      fotoUpload.waits.offline--;
    }
    return;
  }
  fotoUpload.waits.retry++;
  try {
    const delay = Math.min(MAX_WAIT_MS, 1000 * 2 ** (attempt - 1));
    await waitFor(signal, (resolve) => {
      const timer = setTimeout(resolve, delay);
      // Coming back online is a good moment to try at once
      window.addEventListener('online', resolve, { once: true });
      return () => {
        clearTimeout(timer);
        window.removeEventListener('online', resolve);
      };
    });
  } finally {
    fotoUpload.waits.retry--;
  }
}

/** Waits until `continueFotoUpload()`; all files share one wait. */
async function waitForLogin(current: Run): Promise<void> {
  if (!loginWait) {
    loginWait = new Promise<void>((resolve) => {
      resumeLogin = () => {
        resumeLogin = null;
        loginWait = null;
        resolve();
      };
    });
  }
  const wait = loginWait;
  fotoUpload.waits.login++;
  try {
    await waitFor(current.controller.signal, (resolve) => {
      void wait.then(resolve);
      return () => undefined;
    });
  } finally {
    fotoUpload.waits.login--;
  }
}
