import { createServer } from 'node:http';
import { setMockOriginOnListen } from './mock-origin.mjs';
if (
  process.env.CONTAINER_APP_NAME ||
  process.env.CONTAINER_APP_JOB_NAME ||
  process.env.IDENTITY_ENDPOINT
) {
  throw new Error('The demo server is local only');
}
process.env.MOCK_API = '1';
const { handler } = await import('../build/handler.js');
const { mockApiMiddleware } = await import('../../web/dev/mock-data/mock.mjs');
const mock = mockApiMiddleware();
const server = createServer((req, res) => mock(req, res, () => handler(req, res)));
setMockOriginOnListen(server);
server.listen(Number(process.env.PORT ?? 4321), process.env.HOST ?? '127.0.0.1');
