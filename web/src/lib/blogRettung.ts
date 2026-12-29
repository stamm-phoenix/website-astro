import { rescueValues } from './geretteteEingaben';
import { readRescueValue } from './rettungsSpeicher';

/** What the blog editor keeps across a new login in the same window (`geretteteEingaben.ts`). */
export interface BlogEntwurf {
  /** Version of the post the text was written on; empty for a new one. */
  etag: string;
  form: { title: string; date: string; published: boolean; content: string };
  /** Whether the post itself was edited. Older drafts are treated as edits. */
  edited?: boolean;
  /** Text for sending the post back, not sent yet. */
  feedback: string;
}

const FIELD = 'Beitrag#custom';
const recordOf = (postId: string | null): string => `blog:${postId ?? 'neu'}`;

export function keepBlogEntwurf(postId: string | null, entwurf: BlogEntwurf): boolean {
  const title = entwurf.form.title.trim() || 'Ohne Titel';
  return rescueValues(recordOf(postId), `Beitrag „${title}“`, entwurf.etag, [
    { key: FIELD, kind: 'custom', value: JSON.stringify(entwurf), display: 'Dein Beitrag' },
  ]);
}

function isEntwurf(value: unknown): value is BlogEntwurf {
  if (typeof value !== 'object' || value === null) return false;
  const { etag, form, feedback, edited } = value as Record<string, unknown>;
  if (typeof etag !== 'string' || typeof feedback !== 'string') return false;
  if (edited !== undefined && typeof edited !== 'boolean') return false;
  if (typeof form !== 'object' || form === null) return false;
  const { title, date, published, content } = form as Record<string, unknown>;
  return (
    typeof title === 'string' &&
    typeof date === 'string' &&
    typeof published === 'boolean' &&
    typeof content === 'string'
  );
}

/** Reads the latest usable draft. The editor consumes it after applying its contents. */
export function readBlogEntwurf(
  postId: string | null,
  now: number
): { value: BlogEntwurf; consume: () => void } | null {
  return readRescueValue(recordOf(postId), null, now, FIELD, (stored) => {
    const parsed: unknown = JSON.parse(stored);
    return isEntwurf(parsed) ? parsed : null;
  });
}
