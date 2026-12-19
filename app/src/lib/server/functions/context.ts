import { traceId } from '../monitoring';
/**
 * What the endpoints (router.ts) and the timers (timers.ts) of website-astro both need: the
 * folder of their assets and the context of one call.
 */
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { InvocationContext } from './types';

declare global {
  var __legacyApiDir: string | undefined;
}

/** The API reads its assets relative to its bundle (`api/dist/bundle`, see vite/legacyCode.ts). */
export function useLegacyApiDir(): void {
  globalThis.__legacyApiDir ??= resolve('../api/dist/bundle');
}

/** The context of one call of the function `name`; it logs to the console of the container. */
export function createContext(name: string): InvocationContext {
  const invocationId = randomUUID();
  return { invocationId, functionName: name, ...operationLogger(name, invocationId) };
}

export function operationLogger(
  name: string,
  invocationId?: string
): Pick<InvocationContext, 'log' | 'trace' | 'debug' | 'info' | 'warn' | 'error'> {
  function logger(level: 'log' | 'debug' | 'info' | 'warn' | 'error') {
    return (...args: unknown[]) => {
      if (!process.env.CONTAINER_APP_NAME && !process.env.CONTAINER_APP_JOB_NAME) {
        console[level](`[${name}]`, ...args);
        return;
      }
      // Legacy messages can contain addresses, SQL and request bodies.
      console[level](JSON.stringify({ level, operation: name, invocationId, traceId: traceId() }));
    };
  }
  return {
    log: logger('log'),
    trace: logger('debug'),
    debug: logger('debug'),
    info: logger('info'),
    warn: logger('warn'),
    error: logger('error'),
  };
}
