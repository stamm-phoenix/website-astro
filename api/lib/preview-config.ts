export const PREVIEW_CLIENT_ID = '9061dde6-d6f4-4f7c-b047-54795c00f607';
export const PREVIEW_DOMAIN = 'salmonhill-08cedb45.germanywestcentral.azurecontainerapps.io';

export function previewNumber(host: string): string | undefined {
  const separator = host.indexOf('.');
  if (host.slice(separator + 1) !== PREVIEW_DOMAIN) return undefined;
  return /^stamm-phoenix-pr-([1-9]\d{0,5})$/.exec(host.slice(0, separator))?.[1];
}
