import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { BlockBlobClient } from '@azure/storage-blob';
import { getBlob, useBlobStorage } from '../lib/blob-storage';

test('a blob is read with one request; a missing one is undefined', async (t) => {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    if (request.url?.includes('fehlt')) {
      response.writeHead(404, { 'x-ms-error-code': 'BlobNotFound' }).end();
      return;
    }
    response.writeHead(200, { 'content-length': '4', etag: '"1"' }).end('Foto');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  t.after(
    useBlobStorage({
      account: 'test',
      container: 'test',
      credential: { getToken: async () => null },
    })
  );
  const { port } = server.address() as AddressInfo;
  // The real SDK client against the local server, without credentials
  const download = BlockBlobClient.prototype.download;
  t.mock.method(
    BlockBlobClient.prototype,
    'download',
    function (this: BlockBlobClient, ...args: Parameters<typeof download>) {
      return download.apply(
        new BlockBlobClient(`http://127.0.0.1:${port}/test/${this.name}`),
        args
      );
    }
  );

  assert.equal((await getBlob('da.webp'))?.toString(), 'Foto');
  assert.deepEqual(requests, ['GET /test/da.webp']);
  assert.equal(await getBlob('fehlt.webp'), undefined);
});
