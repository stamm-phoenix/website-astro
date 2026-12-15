import { expect } from '@playwright/test';
import type { Locator } from '@playwright/test';

/**
 * Opens a stored receipt for editing. The Kasse decides on a receipt first (Annehmen,
 * Ablehnen); „Bearbeiten“ then sits behind „Mehr“.
 */
export async function bearbeiten(dialog: Locator): Promise<void> {
  const direct = dialog.getByRole('button', { name: 'Bearbeiten', exact: true });
  if (!(await direct.isVisible())) {
    await dialog.getByRole('button', { name: 'Mehr', exact: true }).click();
  }
  await dialog.page().getByRole('button', { name: 'Bearbeiten', exact: true }).click();
}

/** A stored receipt is shown again to look at, with its actions. */
export async function expectZumLesen(dialog: Locator): Promise<void> {
  await expect(dialog.getByRole('button', { name: /^(Bearbeiten|Mehr)$/ }).first()).toBeVisible();
}
