import { AsyncLocalStorage } from 'node:async_hooks';
import { channel } from 'node:diagnostics_channel';
import {
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import { BasicTracerProvider, BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { AzureMonitorTraceExporter } from '@azure/monitor-opentelemetry-exporter';

const active = new AsyncLocalStorage<{ span: Span; tracer: Tracer }>();

function configure(): BasicTracerProvider | undefined {
  const connectionString = process.env.MONITOR_CONNECTION_STRING;
  if (
    !connectionString ||
    (process.env.APP_ENVIRONMENT && process.env.APP_ENVIRONMENT !== 'production')
  )
    return;
  try {
    const exporter = new AzureMonitorTraceExporter({
      connectionString,
      disableOfflineStorage: true,
    });
    const provider = new BasicTracerProvider({
      resource: resourceFromAttributes({ 'service.name': 'stamm-phoenix-web' }),
      spanProcessors: [new BatchSpanProcessor(exporter, { exportTimeoutMillis: 4000 })],
    });
    subscribeDependencies();
    process.once('sveltekit:shutdown', () => void provider.shutdown().catch(exportFailed));
    return provider;
  } catch {
    exportFailed();
    return;
  }
}

function exportFailed(): void {
  console.warn(JSON.stringify({ event: 'monitor-unavailable' }));
}

const provider = configure();
const tracer = provider?.getTracer('website');

export async function flushMonitoring(): Promise<void> {
  await provider?.forceFlush().catch(exportFailed);
}

// Only names from the function registry, never the incoming path or query.
export function apiOperation(name: string): void {
  active.getStore()?.span.updateName(`api ${name}`);
}

export function traceId(): string | undefined {
  return active.getStore()?.span.spanContext().traceId;
}

export async function monitor<T>(
  name: string,
  work: () => Promise<T>,
  status: (value: T) => number,
  source = tracer
): Promise<T> {
  if (!source) return work();
  const span = source.startSpan(name, { kind: SpanKind.SERVER }, ROOT_CONTEXT);
  let code = 500;
  try {
    const result = await active.run({ span, tracer: source }, work);
    code = status(result);
    return result;
  } finally {
    if (name.startsWith('job ')) {
      console.info(
        JSON.stringify({ event: name, success: code < 400, traceId: span.spanContext().traceId })
      );
    } else {
      span.setAttributes({
        'http.request.method': name.split(' ')[0],
        'http.response.status_code': code,
      });
    }
    if (code >= 400) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
  }
}

function dependency(name: string, startTime?: number): Span | undefined {
  const parent = active.getStore();
  if (!parent) return;
  return parent.tracer.startSpan(
    name,
    { kind: SpanKind.CLIENT, startTime },
    trace.setSpan(ROOT_CONTEXT, parent.span)
  );
}

interface HttpEvent {
  request: { origin: string };
  response?: { statusCode: number };
}

// Node fetch uses Undici. Keep only the service name, never headers, URLs or response bodies.
export function subscribeDependencies(): () => void {
  const pending = new WeakMap<object, Span>();
  function start(message: unknown): void {
    const { request } = message as HttpEvent;
    const service =
      request.origin === 'https://graph.microsoft.com'
        ? 'Microsoft Graph'
        : request.origin === 'https://api.campflow.de'
          ? 'CampFlow'
          : undefined;
    if (!service) return;
    const span = dependency(service);
    if (span) pending.set(request, span);
  }
  function finish(message: unknown): void {
    const { request, response } = message as HttpEvent;
    const span = pending.get(request);
    if (!span) return;
    pending.delete(request);
    if (!response || response.statusCode >= 400) span.setStatus({ code: SpanStatusCode.ERROR });
    if (response) span.setAttribute('http.response.status_code', response.statusCode);
    span.end();
  }
  function sql(message: unknown): void {
    const { duration, failed } = message as { duration: number; failed: boolean };
    const end = Date.now();
    const span = dependency('Azure SQL', end - duration);
    span?.setAttribute('db.system', 'mssql');
    if (failed) span?.setStatus({ code: SpanStatusCode.ERROR });
    span?.end(end);
  }
  const handlers = {
    'undici:request:create': start,
    'undici:request:headers': finish,
    'undici:request:error': finish,
    'website:sql': sql,
  };
  for (const [name, handler] of Object.entries(handlers)) channel(name).subscribe(handler);
  return () => {
    for (const [name, handler] of Object.entries(handlers)) channel(name).unsubscribe(handler);
  };
}
