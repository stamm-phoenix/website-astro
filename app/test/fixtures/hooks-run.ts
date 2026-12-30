/**
 * The server hooks in a process of their own, as in the web app on Azure but without any access:
 * starts the warm-up, answers requests during and after it and shuts down. Prints one line of
 * JSON; that the process ends by itself is part of the test (`server-hooks.test.ts`).
 */
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { CONFIG } from '../../../api/lib/config';
import { initialAnswer } from '../../../web/src/lib/initialAnswers';
import { handle, init } from '../../src/hooks.server';
import { registerRoute } from '../../src/lib/server/functions/registry';
import { teamRoles } from '../../src/lib/server/principal';
import { writeSession } from '../../src/lib/server/session';

const HOST = 'https://www.stamm-phoenix.de';
const session = { oid: 'oid-lea', tid: CONFIG.azure.tenantId, login: 'lea@stamm-phoenix.de' };
const jar = new Map<string, string>();
const cookies = {
  get: (name: string) => jar.get(name),
  set: (name: string, value: string) => void jar.set(name, value),
} as unknown as Cookies;

const FOTO = 'private, max-age=86400, immutable';
for (const [route, status] of [
  ['intern/testfoto/{name}', 200],
  ['intern/testfehler/{name}', 404],
  ['testfoto/{name}', 200],
] as const)
  registerRoute(route, {
    methods: ['GET'],
    route,
    handler: () => ({ status, headers: { 'Cache-Control': FOTO }, body: 'x' }),
  });

registerRoute('testrolle', {
  methods: ['GET'],
  route: 'intern/pflege/belege/rolle',
  handler: (request) => {
    const principal = request.headers.get('x-ms-client-principal') ?? '';
    const { userDetails } = JSON.parse(Buffer.from(principal, 'base64').toString());
    return { jsonBody: { login: userDetails } };
  },
});
// Slower than the HTML waits
registerRoute('testsumme', {
  methods: ['GET'],
  route: 'intern/kostenstellen/summen',
  handler: async (request) => {
    const principal = request.headers.get('x-ms-client-principal') ?? '';
    const { userDetails } = JSON.parse(Buffer.from(principal, 'base64').toString());
    summen.push(userDetails);
    await new Promise((resolve) => setTimeout(resolve, 900));
    return { jsonBody: { summe: userDetails } };
  },
});
const summen: string[] = [];
type ResolveOptions = NonNullable<Parameters<Parameters<Handle>[0]['resolve']>[1]>;

/** The whole HTML of a page for one person, rendered while others are. */
async function seite(jarOf: Cookies, path: string): Promise<string> {
  const url = new URL(path, HOST);
  const event = { url, request: new Request(url), cookies: jarOf, locals: {}, route: { id: path } };
  const resolve = async (_: unknown, options: ResolveOptions): Promise<Response> => {
    await new Promise((done) => setTimeout(done, 5));
    const login = initialAnswer('/.auth/me')?.data as { clientPrincipal: { userDetails: string } };
    const html = `<body>${login.clientPrincipal.userDetails}<script>{__sveltekit_1={}}</script>`;
    return new Response(await options.transformPageChunk!({ html, done: true }));
  };
  const response = await handle({ event, resolve } as never);
  return response.text();
}

/** What the last page was rendered with. */
let rolle: unknown;

async function ask(path: string, withLogin = true): Promise<[number, string | null]> {
  const url = new URL(path, HOST);
  const event = {
    url,
    request: new Request(url),
    cookies: withLogin ? cookies : ({ get: () => undefined } as unknown as Cookies),
    locals: {},
    route: { id: path.startsWith('/api/') ? null : path },
  } as unknown as RequestEvent;
  const resolve = async (): Promise<Response> => {
    rolle = initialAnswer('/api/intern/pflege/belege/rolle')?.data;
    return new Response('<html>');
  };
  const response = await handle({ event, resolve } as never);
  return [response.status, response.headers.get('cache-control')];
}

await init();
writeSession(cookies, session, new URL(HOST));
await teamRoles(session, async () => [CONFIG.staff.teams.leitende.groupId]);

const kasse = { ...session, oid: 'oid-kim', login: 'kim@stamm-phoenix.de' };
const kasseJar = new Map<string, string>();
const kasseCookies = {
  get: (name: string) => kasseJar.get(name),
  set: (name: string, value: string) => void kasseJar.set(name, value),
} as unknown as Cookies;
writeSession(kasseCookies, kasse, new URL(HOST));
const { leitende, kasse: kassenTeam } = CONFIG.staff.teams;
await teamRoles(kasse, async () => [leitende.groupId, kassenTeam.groupId]);

const waits: number[] = [];
const during = Date.now() + 1500;
while (Date.now() < during) {
  const start = performance.now();
  const [status] = await ask('/healthz');
  if (status !== 200) throw new Error('healthz');
  waits.push(performance.now() - start);
  await new Promise((resolve) => setTimeout(resolve, 20));
}
const result = {
  longestWait: Math.max(...waits),
  page: await ask('/leitendenbereich'),
  belege: await ask('/leitendenbereich/belege'),
  rolle,
  zugleich: await Promise.all(
    [cookies, kasseCookies].map(async (of) => {
      const html = await seite(of, '/leitendenbereich/kostenstellen');
      return ['lea@', 'kim@', 'phoenixLate["/api/intern/kostenstellen/summen"]'].map((text) =>
        html.includes(text)
      );
    })
  ),
  summen,
  foto: await ask('/api/intern/testfoto/a.jpg'),
  ohneLogin: await ask('/api/intern/testfoto/a.jpg', false),
  fehler: await ask('/api/intern/testfehler/a.jpg'),
  oeffentlich: await ask('/api/testfoto/a.jpg'),
};
process.emit('sveltekit:shutdown' as never);
console.log(JSON.stringify(result));
