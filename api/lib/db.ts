import { channel } from 'node:diagnostics_channel';
import { ETAG_PATTERN } from './etag-version';
import { addTiming, measureTiming } from './server-timing';
import { Kysely, MssqlDialect, sql } from 'kysely';
import type { Transaction } from 'kysely';
import * as Tarn from 'tarn';
import * as Tedious from 'tedious';
import { CONFIG } from './config';
import type { Database } from './db-schema';
import { getCredential } from './token';

/** The database or a running transaction; data functions accept both. */
export type Db = Kysely<Database> | Transaction<Database>;

export interface DatabaseTarget {
  server: string;
  database: string;
  port?: number;
  authentication: Tedious.ConnectionAuthentication;
  /** Only for the local test container with its self-signed certificate. */
  trustServerCertificate?: boolean;
  /** Milliseconds per statement; 30 seconds unless a script needs longer (CREATE DATABASE). */
  requestTimeout?: number;
}

/** Connections the main pool keeps open while idle; none unless `keepDatabaseConnected` ran. */
let keptConnections = 0;
let instance: Kysely<Database> | undefined;
let lockInstance: Kysely<Database> | undefined;
let override: DatabaseTarget | undefined;

/** Azure SQL with the certificate of the app registration (Entra authentication only). */
function configuredTarget(): DatabaseTarget {
  const credential = getCredential();
  return {
    server: CONFIG.database.server,
    database: CONFIG.database.name,
    authentication: {
      type: 'token-credential',
      options: {
        credential: {
          getToken: (scopes, options) =>
            measureTiming('token', () => credential.getToken(scopes, options)),
        },
      },
    },
  };
}

interface PoolOptions {
  /** Connections that stay open however long they are idle. */
  min?: number;
  idleTimeoutMillis?: number;
  /** A seam for the tests. */
  connect?: (config: Tedious.ConnectionConfiguration) => Tedious.Connection;
}

export function createDatabase(
  target: DatabaseTarget,
  {
    min = 0,
    idleTimeoutMillis = 10 * 60_000,
    connect = (config) => new Tedious.Connection(config),
  }: PoolOptions = {}
): Kysely<Database> {
  return new Kysely<Database>({
    log: (event) => {
      addTiming('query', event.queryDurationMillis);
      channel('website:sql').publish({
        duration: event.queryDurationMillis,
        failed: event.level === 'error',
      });
    },
    dialect: new MssqlDialect({
      // Connections stay open for ten idle minutes: opening one to Azure SQL (TLS, login, token)
      // takes longer than most queries, and leaders often pause a few minutes between pages
      tarn: { ...Tarn, options: { min, max: 10, idleTimeoutMillis } },
      tedious: {
        ...Tedious,
        connectionFactory: () => {
          const start = performance.now();
          const connection = connect({
            server: target.server,
            authentication: target.authentication,
            options: {
              database: target.database,
              port: target.port ?? 1433,
              encrypt: true,
              trustServerCertificate: target.trustServerCertificate ?? false,
              connectTimeout: 30_000,
              requestTimeout: target.requestTimeout ?? 30_000,
              // Dates are UTC on both sides; never the host's time zone.
              useUTC: true,
            },
          });
          connection.once('connect', () => addTiming('connection', performance.now() - start));
          return connection;
        },
      },
    }),
  });
}

/** The shared connection pool of this process. */
export function getDb(): Kysely<Database> {
  instance ??= createDatabase(override ?? configuredTarget(), { min: keptConnections });
  return instance;
}

/** Below the 30 minutes after which Azure SQL ends an idle connection. */
const CHECK_CONNECTIONS_MS = 4 * 60_000;

/**
 * Takes all kept connections out of the pool at the same time: it tests each one with a query
 * before handing it out and replaces one that no longer answers.
 */
export async function checkConnections(db = getDb(), connections = keptConnections): Promise<void> {
  let missing = connections;
  let release = (): void => undefined;
  const allTaken = new Promise<void>((resolve) => (release = resolve));
  await Promise.all(
    Array.from({ length: connections }, () =>
      db
        .connection()
        .execute(async () => {
          // One given back early would be handed out again, and another never tested
          if (--missing === 0) release();
          await allTaken;
        })
        .catch((error: unknown) => {
          release();
          throw error;
        })
    )
  );
}

/**
 * Keeps two connections of the main pool open and checks them every few minutes, so a page after
 * a pause pays neither TLS and login nor the wait for a connection that died meanwhile. For the
 * web server only, before its first query: open connections keep a process running, so it must
 * call the returned function to exit.
 */
export function keepDatabaseConnected(onFailure: (error: unknown) => void): () => Promise<void> {
  keptConnections = 2;
  const timer = setInterval(() => void checkConnections().catch(onFailure), CHECK_CONNECTIONS_MS);
  timer.unref();
  return async () => {
    clearInterval(timer);
    keptConnections = 0;
    await closeDatabase();
  };
}

/** Long-lived request locks use their own pool so they cannot starve the data queries they protect. */
export function getLockDb(): Kysely<Database> {
  lockInstance ??= createDatabase(override ?? configuredTarget());
  return lockInstance;
}

/** Points the pool at another database (tests, local scripts). Returns a function to close it. */
export function useDatabase(target: DatabaseTarget): () => Promise<void> {
  // A replaced pool left open keeps the process running until its idle connections time out
  void Promise.all([instance?.destroy(), lockInstance?.destroy()]);
  override = target;
  instance = undefined;
  lockInstance = undefined;
  return async () => {
    const current = instance;
    const currentLock = lockInstance;
    lockInstance = undefined;
    override = undefined;
    instance = undefined;
    await Promise.all([current?.destroy(), currentLock?.destroy()]);
  };
}

/** A conditional write found a newer version than the one loaded by the caller. */
export class VersionConflictError extends Error {
  readonly statusCode = 412;

  constructor() {
    super('Der Eintrag wurde inzwischen geändert. Bitte neu laden.');
    this.name = 'VersionConflictError';
  }
}

/** The row to change does not exist (any more). */
export class RecordNotFoundError extends Error {
  readonly statusCode = 404;

  constructor() {
    super('Der Eintrag wurde nicht gefunden.');
    this.name = 'RecordNotFoundError';
  }
}

/** SQL Server error number of a failed request, if any. */
export function getSqlErrorNumber(error: unknown): number | undefined {
  const value = (error as { number?: unknown })?.number;
  return typeof value === 'number' ? value : undefined;
}

/** Distinguish a specific foreign key from CHECK constraints sharing SQL error 547. */
export function isForeignKeyViolation(error: unknown, constraint: string): boolean {
  return (
    getSqlErrorNumber(error) === 547 &&
    error instanceof Error &&
    (error.message.includes(`"${constraint}"`) || error.message.includes(`'${constraint}'`))
  );
}

const DEADLOCK = 1205;
const MAX_ATTEMPTS = 3;

/**
 * Runs `work` in one transaction and commits only if it completes. A deadlock victim is
 * retried, so `work` must not have side effects outside the database.
 */
export async function inTransaction<T>(
  work: (trx: Transaction<Database>) => Promise<T>
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await getDb().transaction().execute(work);
    } catch (error: unknown) {
      if (getSqlErrorNumber(error) !== DEADLOCK || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}

/**
 * Serializes transactions working on the same resource (e.g. the capacity of all slots or one
 * Dispo plan) until the transaction ends.
 */
export async function lockResource(
  trx: Transaction<Database>,
  resource: string,
  mode: 'Exclusive' | 'Shared' = 'Exclusive'
): Promise<void> {
  const result = await sql<{ result: number }>`
    DECLARE @result int;
    EXEC @result = sp_getapplock
      @Resource = ${resource}, @LockMode = ${mode}, @LockOwner = 'Transaction',
      @LockTimeout = 20000;
    SELECT @result AS result;
  `.execute(trx);
  if ((result.rows[0]?.result ?? -1) < 0) throw new Error(`Lock ${resource} not granted`);
}

/** The version of a row as sent to clients, in the quoted form of an ETag. */
export function toVersion(rowversion: Buffer): string {
  return `"${rowversion.toString('hex')}"`;
}

/** The rowversion of a client version, or `undefined` if it is malformed. */
function fromVersion(version: string | undefined): Buffer | undefined {
  const match = ETAG_PATTERN.exec(version?.trim() ?? '');
  return match ? Buffer.from(match[1], 'hex') : undefined;
}

/** Requires a well-formed version, so a missing one never becomes an unconditional write. */
export function requireRowversion(version: string | undefined): Buffer {
  const parsed = fromVersion(version);
  if (!parsed) throw new VersionConflictError();
  return parsed;
}

/** Date-only columns arrive as UTC midnight; this returns `YYYY-MM-DD`. */
export function toDateString(value: Date | string): string {
  return typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

/** Reads a JSON array of strings from a column; anything else becomes an empty list. */
export function parseStringList(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** Parses a numeric ID from a route or a client; anything else is no ID. */
export function parseId(id: string): number | undefined {
  return /^\d{1,9}$/.test(id) ? Number(id) : undefined;
}

/** Closes the connection pool, if one was opened (scripts call this before exiting). */
export async function closeDatabase(): Promise<void> {
  const current = instance;
  const currentLock = lockInstance;
  instance = undefined;
  lockInstance = undefined;
  await Promise.all([current?.destroy(), currentLock?.destroy()]);
}
