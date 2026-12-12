import type { InvocationContext } from '@azure/functions';
import { z } from 'zod';
import { getDb, getSqlErrorNumber } from './db';
import { EnvironmentVariable, getEnvironment } from './environment';

import { assertProductionIntegrationReadsAllowed } from './external-write-policy';
/**
 * Access token for the Instagram API (Instagram Login). Long-lived tokens expire after 60 days
 * and can only be refreshed while still valid, so the current token lives in Azure SQL
 * (`content.instagram_token`) and is refreshed on use. INSTAGRAM_ACCESS_TOKEN is only the initial (or replacement) token.
 */

export const INSTAGRAM_GRAPH_URL = 'https://graph.instagram.com';

const CACHE_TTL_MS = 60 * 60_000;
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60_000;
const TIMEOUT_MS = 10_000;

interface StoredToken {
  token: string;
  /** NaN if unknown */
  refreshedAt: number;
}

let cached: { token: string; expires: number } | undefined;
let pending: Promise<string> | undefined;

/** Returns a valid access token, refreshing and storing it when it is older than a week. */
export function getInstagramToken(context: InvocationContext): Promise<string> {
  assertProductionIntegrationReadsAllowed('Instagram');
  if (cached && cached.expires > Date.now()) {
    return Promise.resolve(cached.token);
  }
  pending ??= loadToken(context)
    .then((token) => {
      cached = { token, expires: Date.now() + CACHE_TTL_MS };
      return token;
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}

/**
 * Called when Instagram rejected `rejectedToken`. If INSTAGRAM_ACCESS_TOKEN holds a different
 * token (e.g. a newly generated one after the stored token expired), it replaces the stored token.
 * @returns The replacement token, or undefined if there is none.
 */
export async function replaceInstagramToken(
  rejectedToken: string,
  context: InvocationContext
): Promise<string | undefined> {
  const initialToken = getEnvironment(EnvironmentVariable.INSTAGRAM_ACCESS_TOKEN);
  if (initialToken === rejectedToken) {
    return undefined;
  }
  context.warn('Instagram rejected the stored token, switching to INSTAGRAM_ACCESS_TOKEN');
  await storeToken(initialToken);
  cached = { token: initialToken, expires: Date.now() + CACHE_TTL_MS };
  return initialToken;
}

async function loadToken(context: InvocationContext): Promise<string> {
  const stored = await readStoredToken();
  if (!stored) {
    const initialToken = getEnvironment(EnvironmentVariable.INSTAGRAM_ACCESS_TOKEN);
    await storeToken(initialToken);
    return initialToken;
  }

  // Also refreshes if the timestamp is missing or unreadable (NaN)
  if (!(Date.now() - stored.refreshedAt < REFRESH_AFTER_MS)) {
    try {
      const token = await refreshToken(stored.token);
      await storeToken(token);
      context.log('Instagram access token refreshed');
      return token;
    } catch (error: unknown) {
      // The old token stays valid for weeks; the next attempt follows after CACHE_TTL_MS
      context.warn(
        `Refreshing the Instagram access token failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return stored.token;
}

async function readStoredToken(): Promise<StoredToken | undefined> {
  const row = await getDb()
    .selectFrom('content.instagram_token')
    .select(['token', 'refreshed_at'])
    .where('id', '=', 1)
    .executeTakeFirst();
  if (!row) return undefined;
  return { token: row.token, refreshedAt: row.refreshed_at?.getTime() ?? Number.NaN };
}

/** Stores the token as the only row. */
async function storeToken(token: string): Promise<void> {
  const refreshedAt = new Date().toISOString();
  const result = await getDb()
    .updateTable('content.instagram_token')
    .set({ token, refreshed_at: refreshedAt })
    .where('id', '=', 1)
    .executeTakeFirst();
  if (Number(result.numUpdatedRows) > 0) return;
  try {
    await getDb()
      .insertInto('content.instagram_token')
      .values({ id: 1, token, refreshed_at: refreshedAt })
      .execute();
  } catch (error: unknown) {
    // Another instance stored a token at the same time; it is just as valid
    if (![2601, 2627].includes(getSqlErrorNumber(error) ?? 0)) throw error;
  }
}

/** The answer of the refresh: the new token, or the error message of Instagram. */
const refreshResponseSchema = z
  .object({
    access_token: z.string().optional().catch(undefined),
    error: z
      .object({ message: z.string().catch('') })
      .optional()
      .catch(undefined),
  })
  .catch({ access_token: undefined, error: undefined });

async function refreshToken(token: string): Promise<string> {
  const params = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token });
  // Never log this URL, it contains the token
  const response = await fetch(`${INSTAGRAM_GRAPH_URL}/refresh_access_token?${params.toString()}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = refreshResponseSchema.parse(await response.json().catch(() => undefined));
  if (!response.ok || body.access_token === undefined) {
    const message = body.error?.message ?? '';
    throw new Error(`Instagram responded with ${response.status} ${message}`.trim());
  }
  return body.access_token;
}
