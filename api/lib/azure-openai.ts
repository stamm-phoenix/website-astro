import type { AzureOpenAiDeployment } from './config-types';
export type { AzureOpenAiDeployment } from './config-types';
import { getCredential } from './token';

import { assertProductionIntegrationReadsAllowed } from './external-write-policy';
/**
 * Requests to a model deployment on Azure OpenAI with structured outputs (strict JSON schema),
 * shared by the receipt check (`beleg-check.ts`), the date detection of the minutes
 * (`protokoll-termin.ts`), task proposals (`protokoll-aufgaben.ts`) and the AI of the
 * Essensplanung (`essen-ki.ts`). With
 * `AZURE_OPENAI_API_KEY` the key is used, otherwise the app registration (Entra ID). See
 * docs/belege-ki-pruefung.md for the setup.
 */

export class AzureOpenAiError extends Error {
  /** HTTP status of the deployment, when it answered with an error. */
  readonly status?: number;
  /** Seconds to wait before asking again, from `Retry-After` of a 429 or 503. */
  readonly retryAfterSeconds?: number;
  /** The request ran out of time. */
  readonly timedOut: boolean;

  constructor(
    message: string,
    details: { status?: number; retryAfterSeconds?: number; timedOut?: boolean } = {}
  ) {
    super(message);
    this.name = 'AzureOpenAiError';
    this.status = details.status;
    this.retryAfterSeconds = details.retryAfterSeconds;
    this.timedOut = details.timedOut ?? false;
  }
}

const TIMED_OUT = (): AzureOpenAiError =>
  new AzureOpenAiError('Azure OpenAI request timed out', { timedOut: true });

/**
 * Seconds from `retry-after-ms` or `retry-after` (seconds or an HTTP date); undefined without a
 * usable value. Capped at an hour, so a strange header never shows a strange wait.
 */
export function readRetryAfter(headers: Headers, now = Date.now()): number | undefined {
  const ms = Number(headers.get('retry-after-ms'));
  let seconds: number | undefined;
  if (headers.get('retry-after-ms') && Number.isFinite(ms) && ms >= 0) seconds = ms / 1000;
  else {
    const value = headers.get('retry-after')?.trim();
    if (!value) return undefined;
    if (/^\d+(\.\d+)?$/.test(value)) seconds = Number(value);
    else {
      const date = Date.parse(value);
      if (Number.isNaN(date)) return undefined;
      seconds = Math.max(0, (date - now) / 1000);
    }
  }
  return Math.min(Math.ceil(seconds), 3600);
}

export interface StructuredRequest {
  /** Name of the schema, sent to the model. */
  schemaName: string;
  schema: Record<string, unknown>;
  messages: { role: 'system' | 'user'; content: unknown }[];
  maxCompletionTokens: number;
  timeoutMs: number;
}

/** Whether both endpoint and deployment are set; empty values switch the feature off. */
export function isDeploymentConfigured(deployment: AzureOpenAiDeployment): boolean {
  return deployment.endpoint !== '' && deployment.deployment !== '';
}

/**
 * A counter of calls per day and Functions instance, as a safety net against runaway costs;
 * the hard limit is the deployment's quota. The returned function counts one call and returns
 * false, without counting, once `limit()` calls were made on the current (UTC) day.
 */
export function dailyLimit(limit: () => number): (now?: Date) => boolean {
  const usage = { day: '', count: 0 };
  return (now = new Date()) => {
    const day = now.toISOString().slice(0, 10);
    if (usage.day !== day) {
      usage.day = day;
      usage.count = 0;
    }
    if (usage.count >= limit()) return false;
    usage.count++;
    return true;
  };
}

async function authHeaders(deployment: AzureOpenAiDeployment): Promise<Record<string, string>> {
  if (deployment.provider === 'openai') {
    const key = process.env.OPENAI_API_KEY?.trim();
    if (!key) throw new AzureOpenAiError('OPENAI_API_KEY is missing');
    return { Authorization: `Bearer ${key}` };
  }
  const apiKey = process.env.AZURE_OPENAI_API_KEY?.trim();
  if (apiKey) return { 'api-key': apiKey };
  const token = await getCredential().getToken('https://cognitiveservices.azure.com/.default');
  if (!token) throw new AzureOpenAiError('Failed to acquire Azure OpenAI access token');
  return { Authorization: `Bearer ${token.token}` };
}

/**
 * Sends a chat completion and returns the parsed JSON answer, unchecked. Errors carry only the
 * HTTP status, never the prompt or the answer, so they can be logged.
 */
export async function requestStructuredOutput(
  deployment: AzureOpenAiDeployment,
  request: StructuredRequest
): Promise<unknown> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(TIMED_OUT());
    }, request.timeoutMs);
  });
  try {
    return await Promise.race([
      performStructuredRequest(deployment, request, controller.signal),
      deadline,
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

async function performStructuredRequest(
  deployment: AzureOpenAiDeployment,
  request: StructuredRequest,
  signal: AbortSignal
): Promise<unknown> {
  let response: Response;
  try {
    const headers = await authHeaders(deployment);
    if (signal.aborted) throw TIMED_OUT();
    assertProductionIntegrationReadsAllowed('Azure OpenAI');
    const path = deployment.provider === 'openai' ? '/v1' : '/openai/v1';
    response = await fetch(`${deployment.endpoint}${path}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      signal,
      body: JSON.stringify({
        model: deployment.deployment,
        ...(deployment.reasoningEffort
          ? { reasoning_effort: deployment.reasoningEffort }
          : { temperature: 0 }),
        max_completion_tokens: request.maxCompletionTokens,
        response_format: {
          type: 'json_schema',
          json_schema: { name: request.schemaName, strict: true, schema: request.schema },
        },
        messages: request.messages,
      }),
    });
  } catch (error: unknown) {
    if (error instanceof AzureOpenAiError) throw error;
    throw signal.aborted ? TIMED_OUT() : new AzureOpenAiError('Azure OpenAI unreachable');
  }
  // 429: the quota of the deployment is used up
  if (!response.ok) {
    throw new AzureOpenAiError(`Azure OpenAI request failed: ${response.status}`, {
      status: response.status,
      retryAfterSeconds: readRetryAfter(response.headers),
    });
  }
  let content: unknown;
  try {
    const body = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    content = body.choices?.[0]?.message?.content;
  } catch {
    throw new AzureOpenAiError('Unreadable answer of Azure OpenAI');
  }
  if (typeof content !== 'string') throw new AzureOpenAiError('Empty answer of the model');
  try {
    return JSON.parse(content) as unknown;
  } catch {
    // The message of a SyntaxError quotes the answer; keep it out of the logs
    throw new AzureOpenAiError('The answer of the model is no JSON');
  }
}
