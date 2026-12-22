import type { AccessToken, GetTokenOptions, TokenCredential } from '@azure/identity';

/**
 * Keeps the access tokens of a credential valid for a server that runs all the time. The Azure
 * library renews a token only when a request asks for it in its last five minutes, and the
 * request then waits for the managed identity and Entra. Here a timer does it, and a request gets
 * the token at once.
 */

/** From here on the library hands out a new token; before, asking again returns the same one. */
const RENEW_BEFORE_MS = 5 * 60_000 - 10_000;
/** A token this close to its end is no longer handed out. */
const MIN_VALID_MS = 60_000;
const RETRY_AFTER_MS = 30_000;
/** Many requests wait for the same token, so one that hangs must not hold all of them for ever. */
const LIMIT_MS = 20_000;

function withinLimit<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('No access token in time')), LIMIT_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

interface Kept {
  token?: AccessToken;
  running?: Promise<AccessToken | null>;
  timer?: ReturnType<typeof setTimeout>;
  /** The last renewal failed and was reported. */
  failed?: boolean;
}

export function keepTokens(
  credential: TokenCredential,
  onFailure: (error: unknown) => void
): TokenCredential {
  const tokens = new Map<string, Kept>();

  function schedule(kept: Kept, delay: number, renew: () => Promise<unknown>): void {
    clearTimeout(kept.timer);
    kept.timer = setTimeout(() => {
      renew().catch((error: unknown) => {
        // Said once, not on every try
        if (!kept.failed) onFailure(error);
        kept.failed = true;
        schedule(kept, RETRY_AFTER_MS, renew);
      });
    }, delay);
    // Must not keep the process running
    kept.timer.unref?.();
  }

  return {
    async getToken(scopes, options: GetTokenOptions = {}) {
      const { claims, enableCae, tenantId } = options;
      const key = JSON.stringify([scopes].flat().concat(String(enableCae), tenantId ?? ''));
      const kept: Kept = tokens.get(key) ?? {};
      tokens.set(key, kept);

      const ask = (extra: GetTokenOptions = {}): Promise<AccessToken | null> => {
        // Shared by several requests, so it does not end with the `abortSignal` of one of them
        const running = withinLimit(credential.getToken(scopes, { enableCae, tenantId, ...extra }))
          .then((token) => {
            if (!token) return null;
            kept.token = token;
            kept.failed = false;
            const left = token.expiresOnTimestamp - Date.now();
            schedule(kept, Math.max(RETRY_AFTER_MS, left - RENEW_BEFORE_MS), () => ask());
            return token;
          })
          .finally(() => {
            if (kept.running === running) kept.running = undefined;
          });
        kept.running = running;
        return running;
      };

      // The service refused the token kept here and says what the new one must fulfil
      if (claims) return ask({ claims });
      if (kept.token && kept.token.expiresOnTimestamp - Date.now() > MIN_VALID_MS)
        return kept.token;
      return kept.running ?? ask();
    },
  };
}
