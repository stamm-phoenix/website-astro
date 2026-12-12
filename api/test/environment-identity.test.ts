import assert from 'node:assert/strict';
import test from 'node:test';
import { hasManagedIdentityEndpoint } from '../lib/environment';
import { getCredential } from '../lib/token';

test('managed identity is selected only when Container Apps exposes its endpoint and header', () => {
  const endpoint = process.env.IDENTITY_ENDPOINT;
  const header = process.env.IDENTITY_HEADER;
  try {
    delete process.env.IDENTITY_ENDPOINT;
    delete process.env.IDENTITY_HEADER;
    assert.equal(hasManagedIdentityEndpoint(), false);
    process.env.IDENTITY_ENDPOINT = 'http://localhost/metadata/identity/oauth2/token';
    assert.equal(hasManagedIdentityEndpoint(), false);
    process.env.IDENTITY_HEADER = 'test-header';
    assert.equal(hasManagedIdentityEndpoint(), true);
    assert.equal(getCredential().constructor.name, 'ClientAssertionCredential');
  } finally {
    if (endpoint === undefined) delete process.env.IDENTITY_ENDPOINT;
    else process.env.IDENTITY_ENDPOINT = endpoint;
    if (header === undefined) delete process.env.IDENTITY_HEADER;
    else process.env.IDENTITY_HEADER = header;
  }
});
