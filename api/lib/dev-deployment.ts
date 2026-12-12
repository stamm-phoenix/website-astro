/** Fixed isolation contract for the persistent development app. */
export const DEV_APP_NAME = 'stamm-phoenix-dev';
export const DEV_HOST = `${DEV_APP_NAME}.proudfield-37525178.germanywestcentral.azurecontainerapps.io`;
export const DEV_DATABASE = 'website-dev';
export const DEV_CONTAINER = 'website-dev';

export function validDevDeployment(values: {
  appName?: string;
  appEnvironment?: string;
  database?: string;
  container?: string;
  playwrightApi?: string;
}): boolean {
  return (
    values.appName === DEV_APP_NAME &&
    values.appEnvironment === 'dev' &&
    values.database === DEV_DATABASE &&
    values.container === DEV_CONTAINER &&
    !values.playwrightApi
  );
}
