/**
 * Everything the website changes in CampFlow through the Playwright API: Kostenstellen, Kategorien
 * and receipts. Each write forgets the copies (`campflow-copies.ts`) that show its result.
 */
import { forgetBelegCopies, forgetKostenstellenCopies } from './campflow-copies';
import { PlaywrightApiError, playwrightRequest, REQUEST_TIMEOUT_MS } from './playwright-api';
import {
  belegUploadedSchema,
  kostenstelleSchema,
  kostenstellenListSchema,
} from './playwright-api-schema';
import type { KostenstelleWithCategories } from './playwright-api-schema';
import type { KostenstellenSphaere } from './kostenstellen-model';

/** Validate upstream mappings before relying on them for a financial write. */
function readKostenstelle(value: unknown): KostenstelleWithCategories {
  const result = kostenstelleSchema.safeParse(value);
  if (!result.success) throw new PlaywrightApiError(502, 'Invalid cost centre');
  return result.data;
}

/**
 * Whether two names of a Kostenstelle or Kategorie are the same, ignoring case and runs of spaces:
 * the website saves names with single spaces (`Reader.text`), CampFlow may hold more.
 */
export function sameCampflowName(a: string, b: string): boolean {
  const fold = (text: string): string => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
  return fold(a) === fold(b);
}

/** Ensure the saved expense assignment exists before the contribution becomes attempted. */
export async function ensureCampflowExpenseAssignment(
  costunitName: string,
  categoryName: string,
  sphere: KostenstellenSphaere,
  options: { signal?: AbortSignal } = {}
): Promise<void> {
  // Bound the entire prerequisite workflow, not just each separate browser request.
  const signal = options.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const find = async (): Promise<KostenstelleWithCategories | undefined> => {
    const response = await playwrightRequest<unknown>('/campflow/kostenstellen', {}, { signal });
    const list = kostenstellenListSchema.safeParse(response);
    if (!list.success) throw new PlaywrightApiError(502, 'Invalid cost centre list');
    const matches = list.data.data
      .map(readKostenstelle)
      .filter((unit) => sameCampflowName(unit.name, costunitName));
    // An archived one of the same name only counts if there is no other
    return matches.find((unit) => !unit.archived) ?? matches[0];
  };
  const put = async (
    path: string,
    body: unknown
  ): Promise<KostenstelleWithCategories | undefined> => {
    try {
      return readKostenstelle(
        await playwrightRequest<unknown>(path, {}, { method: 'PUT', body, signal })
      );
    } catch (error: unknown) {
      // A concurrent caller may have created it. Read back; never blindly repeat a PUT.
      if (error instanceof PlaywrightApiError && error.status === 409) return find();
      throw error;
    } finally {
      // Also after an unclear result: it may have been added
      forgetKostenstellenCopies();
    }
  };
  let unit = await find();
  if (!unit)
    unit = await put('/campflow/kostenstellen', {
      name: costunitName,
      categories: [{ name: categoryName, sphere }],
    });
  if (!unit || !sameCampflowName(unit.name, costunitName))
    throw new PlaywrightApiError(502, 'Cost centre creation could not be confirmed');
  if (unit.archived) throw new PlaywrightApiError(409, 'The cost centre is archived');
  if (!unit.categories.some((category) => sameCampflowName(category.name, categoryName))) {
    unit = await put(`/campflow/kostenstellen/${encodeURIComponent(unit.id)}/kategorien`, {
      name: categoryName,
      sphere,
    });
  }
  if (
    !unit ||
    unit.archived ||
    !sameCampflowName(unit.name, costunitName) ||
    !unit.categories.some((category) => sameCampflowName(category.name, categoryName))
  )
    throw new PlaywrightApiError(502, 'Category creation could not be confirmed');
}

/** A receipt to upload to CampFlow and book as an expense (`POST /campflow/belege`). */
export interface CampflowBelegUpload {
  /** File name in CampFlow; the Playwright API's key against duplicates, unique per receipt. */
  filename: string;
  content: Uint8Array;
  description: string;
  /** `YYYY-MM-DD` */
  date: string;
  /**
   * An income instead of an expense. Only sent for income, so expenses work also with a
   * Playwright API that does not know the field yet.
   */
  type?: 'income';
  /** Positive. */
  amountCent: number;
  /** „Auslage durch“: who gets the money back, null if nobody; always null for income. */
  disburser: string | null;
  /** `cun_…` */
  costUnit: string;
  /** `cat_…` */
  category: string;
}

export interface CampflowBelegUploaded {
  /** False if CampFlow had the receipt already, e.g. from an attempt whose answer was lost. */
  created: boolean;
  number: string;
  receiptId: string;
  expenseId: string;
}

/**
 * Uploads a receipt to CampFlow and books it. The Playwright API returns an existing booking
 * with the same file name instead of creating a second one, so repeating a call with the same
 * file name, Kostenstelle and Kategorie after a lost answer is safe.
 */
export async function uploadCampflowBeleg(
  beleg: CampflowBelegUpload,
  options: { signal?: AbortSignal } = {}
): Promise<CampflowBelegUploaded> {
  const { content, ...fields } = beleg;
  let response: unknown;
  try {
    response = await playwrightRequest<unknown>(
      '/campflow/belege',
      {},
      {
        method: 'POST',
        body: { ...fields, content: Buffer.from(content).toString('base64') },
        signal: options.signal,
      }
    );
  } finally {
    // Also after an unclear result: the receipt may have arrived
    forgetBelegCopies();
  }
  const uploaded = belegUploadedSchema.safeParse(response);
  if (!uploaded.success) throw new PlaywrightApiError(502, 'Invalid receipt upload response');
  return uploaded.data;
}
