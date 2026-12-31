import { normalize, searchPattern, searchText } from './listenFilter';
import type { DownloadFile } from './types/oeffentlich';

/** Topic of a file without an own one. */
export const DEFAULT_DOWNLOAD_CATEGORY = 'Allgemein';

/** The topics of the files, sorted, with the default topic last. */
export function downloadCategories(files: readonly Pick<DownloadFile, 'category'>[]): string[] {
  const names = [...new Set(files.map((file) => file.category || DEFAULT_DOWNLOAD_CATEGORY))];
  return names.sort((a, b) => {
    if (a === DEFAULT_DOWNLOAD_CATEGORY) return b === DEFAULT_DOWNLOAD_CATEGORY ? 0 : 1;
    if (b === DEFAULT_DOWNLOAD_CATEGORY) return -1;
    return a.localeCompare(b, 'de');
  });
}

/** Every search word must occur in the file name or topic. Keep the original file order. */
export function filterDownloads<T extends Pick<DownloadFile, 'fileName' | 'category'>>(
  files: readonly T[],
  search: string,
  category: string
): T[] {
  const words = normalize(search).split(/\s+/).filter(Boolean).map(searchPattern);
  return files.filter((file) => {
    const topic = file.category || DEFAULT_DOWNLOAD_CATEGORY;
    if (category && topic !== category) return false;
    if (!words.length) return true;
    const text = searchText(`${file.fileName} ${topic}`);
    return words.every((word) => word.test(text));
  });
}
