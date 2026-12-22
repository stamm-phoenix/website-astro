/**
 * Work that goes on after the answer: mails, the usage statistics, the content build. The change
 * itself is saved by then, so nobody waits. The server finishes this work before it ends
 * (`backgroundSettled`); only a crash loses it.
 */
const running = new Set<Promise<void>>();

/** Lets `work` go on. It reports its own failures; one that still gets here is only logged. */
export function inBackground(work: Promise<unknown>): void {
  const tracked: Promise<void> = work
    .then(
      () => undefined,
      (error: unknown) => {
        // Without the message, which can contain addresses
        const name = error instanceof Error ? error.name : 'UnknownError';
        console.error(JSON.stringify({ level: 'error', event: 'background-failed', error: name }));
      }
    )
    .finally(() => running.delete(tracked));
  running.add(tracked);
}

/** Resolves once nothing is left to do, work started meanwhile included. */
export async function backgroundSettled(): Promise<void> {
  while (running.size > 0) await Promise.all(running);
}
