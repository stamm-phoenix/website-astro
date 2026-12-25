import assert from 'node:assert/strict';
import test from 'node:test';
import { readLimited } from '../lib/response-utils';

test('rejects bodies whose Content-Length exceeds the limit', async () => {
  const response = new Response('hello world', { headers: { 'Content-Length': '11' } });
  await assert.rejects(readLimited(response, 10), /larger than 10 bytes/);
});

test('rejects streamed bodies without Content-Length that exceed the limit', async () => {
  await assert.rejects(readLimited(new Response('hello world'), 10), /larger than 10 bytes/);
});
