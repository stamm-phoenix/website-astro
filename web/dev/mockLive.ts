/** Live connections of the demo, with the streams of the real API (`api/lib/live-stream.ts`). */
import type { ServerResponse } from 'node:http';
import { liveAntwort, type LiveAnfrage } from '../../api/lib/live-stream';
import type { LiveQuelle } from '../../api/lib/live-verteiler';
import type { MockResult } from './mockCore';

/** What can be watched, by the name of its kind; `stand` gives the version of an entry. */
export function mockLiveQuelle(name: string, stand: (key: string) => string | null): LiveQuelle {
  return {
    name,
    intervalMs: 500,
    lies: async (keys) =>
      new Map(
        keys.flatMap((key) => {
          const version = stand(key);
          return version === null ? [] : [[key, version] as const];
        })
      ),
  };
}

export function live(
  quelle: LiveQuelle,
  key: string,
  darf: () => boolean = () => true
): MockResult {
  return { kind: 'live', anfrage: { quelle, key, darf: async () => darf() } };
}

/** Passes the events on until the server ends the connection or the page goes away. */
export async function sendLive(res: ServerResponse, anfrage: LiveAnfrage): Promise<void> {
  const { status, headers, body, jsonBody } = await liveAntwort(anfrage);
  res.writeHead(status, headers);
  if (!body) {
    res.end(JSON.stringify(jsonBody));
    return;
  }
  const reader = body.getReader();
  res.on('close', () => void reader.cancel().catch(() => undefined));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(value);
  }
  res.end();
}
