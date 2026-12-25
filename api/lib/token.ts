import {
  ClientAssertionCredential,
  ClientCertificateCredential,
  ManagedIdentityCredential,
} from '@azure/identity';
import type { TokenCredential } from '@azure/identity';
import { CONFIG } from './config';
import { EnvironmentVariable, getEnvironment, hasManagedIdentityEndpoint } from './environment';
import { Client } from '@microsoft/microsoft-graph-client';
import { chmodSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keepTokens } from './token-keeper';

let cachedCredential: TokenCredential | undefined;
let cachedManagedIdentity: ManagedIdentityCredential | undefined;
let cachedClient: Client | undefined;
let onRenewalFailure: ((error: unknown) => void) | undefined;

export async function getClientAssertion(): Promise<string> {
  cachedManagedIdentity ??= new ManagedIdentityCredential({
    clientId: process.env[EnvironmentVariable.AZURE_RUNTIME_IDENTITY_CLIENT_ID],
  });
  const token = await cachedManagedIdentity.getToken('api://AzureADTokenExchange/.default');
  if (!token) throw new Error('Failed to acquire managed identity token');
  return token.token;
}

/**
 * From now on tokens are renewed before they expire (`token-keeper.ts`). For the web server only,
 * before its first token: a job or a script ends before a token does.
 */
export function keepTokensValid(onFailure: (error: unknown) => void): void {
  onRenewalFailure = onFailure;
  cachedCredential = undefined;
  cachedClient = undefined;
}

export function getCredential(): TokenCredential {
  cachedCredential ??= onRenewalFailure
    ? keepTokens(createCredential(), onRenewalFailure)
    : createCredential();
  return cachedCredential;
}

function createCredential(): TokenCredential {
  if (hasManagedIdentityEndpoint()) {
    return new ClientAssertionCredential(
      CONFIG.azure.tenantId,
      CONFIG.azure.clientId,
      getClientAssertion
    );
  }

  const rawCert = getEnvironment(EnvironmentVariable.AZURE_CLIENT_CERT);
  const tenantId = CONFIG.azure.tenantId;
  const clientId = CONFIG.azure.clientId;

  const cert = rawCert
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\n/g, '\n');

  const tempPath = join(tmpdir(), `azure-cert-${clientId}.pem`);
  writeFileSync(tempPath, cert, { mode: 0o600 });
  chmodSync(tempPath, 0o600);

  return new ClientCertificateCredential(tenantId, clientId, tempPath);
}

export function getClient(): Client {
  if (cachedClient) {
    return cachedClient;
  }

  const credential = getCredential();

  cachedClient = Client.initWithMiddleware({
    authProvider: {
      getAccessToken: async () => {
        const token = await credential.getToken('https://graph.microsoft.com/.default');
        if (!token) {
          throw new Error('Failed to acquire access token');
        }
        return token.token;
      },
    },
  });

  return cachedClient;
}
