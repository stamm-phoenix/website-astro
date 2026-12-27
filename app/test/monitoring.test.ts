import { expect, test } from 'bun:test';
import { channel } from 'node:diagnostics_channel';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { SpanStatusCode } from '@opentelemetry/api';
import {
  apiOperation,
  monitor,
  subscribeDependencies,
  traceId,
} from '../src/lib/server/monitoring';
import { createContext } from '../src/lib/server/functions/context';

test('concurrent requests retain separate traces and exclude payloads', async () => {
  const sink = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(sink)] });
  // Bun can collect subscribed channels between requests. Keep the publishers alive for both.
  const created = channel('undici:request:create');
  const headers = channel('undici:request:headers');
  const sql = channel('website:sql');
  const stop = subscribeDependencies();
  try {
    await Promise.all(
      ['graph.microsoft.com', 'api.campflow.de'].map((host, i) =>
        monitor(
          'GET page',
          async () => {
            apiOperation('list');
            const id = traceId();
            const request = {
              origin: 'https://' + host,
              path: '/private@example.org?token=secret',
            };
            created.publish({ request });
            await Promise.resolve();
            expect(traceId()).toBe(id);
            headers.publish({
              request,
              response: { statusCode: i ? 503 : 200 },
            });
            sql.publish({ duration: 12, failed: false, sql: 'SELECT secret' });
            return i ? 500 : 200;
          },
          (code) => code,
          provider.getTracer('test')
        )
      )
    );
    await provider.forceFlush();
    const spans = sink.getFinishedSpans();
    expect(spans).toHaveLength(6);
    expect(new Set(spans.map((span) => span.spanContext().traceId)).size).toBe(2);
    for (const root of spans.filter((span) => span.name === 'api list')) {
      const children = spans.filter(
        (span) => span.parentSpanContext?.spanId === root.spanContext().spanId
      );
      expect(children).toHaveLength(2);
      expect(children.map((child) => child.name)).toContain('Azure SQL');
    }
    expect(spans.filter((span) => span.status.code === SpanStatusCode.ERROR)).toHaveLength(2);
    expect(JSON.stringify(spans.map((s) => [s.name, s.attributes, s.events]))).not.toMatch(
      /secret|private@/
    );
    expect(traceId()).toBeUndefined();
  } finally {
    stop();
    await provider.shutdown();
  }
});

test('container logs discard personal data and raw errors', () => {
  const original = console.error;
  const previous = process.env.CONTAINER_APP_NAME;
  const lines: string[] = [];
  try {
    process.env.CONTAINER_APP_NAME = 'test';
    console.error = (...args) => lines.push(args.join(' '));
    createContext('list').error('private@example.org', new Error('secret'));
    expect(JSON.parse(lines[0])).toMatchObject({ operation: 'list', level: 'error' });
    expect(lines[0]).not.toMatch(/private|secret/);
  } finally {
    console.error = original;
    if (previous === undefined) delete process.env.CONTAINER_APP_NAME;
    else process.env.CONTAINER_APP_NAME = previous;
  }
});
