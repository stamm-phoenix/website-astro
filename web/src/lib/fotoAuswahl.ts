import { cleanName, fotoKind, numberedName } from './fotoPfade';

// Which picked files are uploaded, and under which name.

/** Files offered for upload, with what was left out and why. */
export interface FotoSelection {
  files: File[];
  /** Not a photo or video, or empty. */
  rejected: string[];
  /** Picked more than once. */
  duplicates: number;
}

/**
 * Extensions for photos and videos whose name has none (e.g. shared from an app), by their type.
 * Only these are taken without extension, and all of them are accepted by the API.
 */
const MEDIA_TYPE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
  'image/tiff': 'tif',
  'image/bmp': 'bmp',
  'image/x-ms-bmp': 'bmp',
  'image/dng': 'dng',
  'image/x-adobe-dng': 'dng',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/3gpp': '3gp',
  'video/3gpp2': '3g2',
  'video/x-msvideo': 'avi',
  'video/x-matroska': 'mkv',
  'video/webm': 'webm',
  'video/mpeg': 'mpg',
  'video/mp2t': 'mts',
  'video/x-ms-wmv': 'wmv',
};

/** Keeps photos and videos, each file once. */
export function selectFotoFiles(picked: Iterable<File>, already: File[] = []): FotoSelection {
  const key = (file: File): string => `${file.name}|${file.size}|${file.lastModified}`;
  const seen = new Set(already.map(key));
  const result: FotoSelection = { files: [], rejected: [], duplicates: 0 };
  for (const file of picked) {
    if (fotoKind(file.name) === 'file' && !MEDIA_TYPE_EXTENSIONS[file.type]) {
      result.rejected.push(file.name);
    } else if (file.size === 0) {
      result.rejected.push(file.name);
    } else if (seen.has(key(file))) {
      result.duplicates++;
    } else {
      seen.add(key(file));
      result.files.push(file);
    }
  }
  return result;
}

/** Name the file gets in SharePoint: cleaned, with an extension the API accepts. */
export function uploadName(file: File, index: number): string {
  // The extension of the original name wins, e.g. if cleaning drops the whole name
  const original = file.name.lastIndexOf('.');
  const known =
    original > 0 && fotoKind(file.name) !== 'file' ? file.name.slice(original + 1) : null;
  const ext = known ?? MEDIA_TYPE_EXTENSIONS[file.type] ?? 'jpg';
  let name = cleanName(file.name);
  if (fotoKind(name) === 'file') {
    // e.g. a photo without extension from an app; the type tells what it is
    name = cleanName(`${name || `Foto ${index + 1}`}.${ext}`);
  }
  return name || `Foto ${index + 1}.${ext}`;
}

/** Allocates names in selection order for one upload batch. */
export function createFotoUploadNameAllocator(): (file: File, index: number) => string {
  const taken = new Set<string>();
  const nextSuffix = new Map<string, number>();

  return (file, index) => {
    const base = uploadName(file, index);
    let name = base;
    let key = name.toLowerCase();
    if (taken.has(key)) {
      // Earlier candidates for this exact base are already taken. Other bases can still
      // claim later candidates, so check the shared set after adding each suffix.
      let suffix = nextSuffix.get(base) ?? 1;
      do {
        name = numberedName(base, suffix++);
        key = name.toLowerCase();
      } while (taken.has(key));
      nextSuffix.set(base, suffix);
    }
    taken.add(key);
    return name;
  };
}
