import { RETRY_MS, inTime } from './livePageCache';

export interface LivePostsOptions {
  /** Status and HTML of the page, and the version of the post that it shows */
  render: (path: string) => Promise<{ status: number; body: string; version?: string }>;
  /** The version in the database at this moment; `undefined` if no such post is published */
  readVersion: (path: string) => Promise<string | undefined>;
  onError?: (error: unknown) => void;
  now?: () => number;
  /** How long a visitor waits for an answer */
  waitMs?: number;
}

/** `gone`: no such post is published. `undefined`: nobody could tell in time. */
export type LivePost = { body: string } | 'gone' | undefined;

interface Work {
  result: Promise<LivePost>;
  /** For everybody who came after `result` was started */
  next?: Promise<LivePost>;
}

/** Half of the database connections (api/lib/db.ts); the others stay free for everything else. */
export const MAX_RUNNING = 5;
/** How often a post may change while it is rendered */
const MAX_ATTEMPTS = 3;
/** Anybody can ask for posts that never existed; the oldest of them are forgotten. */
const MAX_GONE = 1_000;

/**
 * Pages of blog posts, never from a copy: a withdrawn post must be gone on every replica, and a
 * replica does not hear of changes saved by another one. So the database has the last word after
 * the rendering, right before the answer. What is withdrawn after that check, while the answer is
 * on its way, cannot be called back.
 *
 * Visitors share work only if it starts after they asked. Each post has one piece of work at a
 * time, which keeps its place until it ends, even when nobody waits for it any more.
 */
export class LivePosts {
  private readonly running = new Map<string, Work>();
  /** Oldest failure first */
  private readonly failedAt = new Map<string, number>();
  private readonly gone = new Set<string>();
  private readonly now: () => number;

  constructor(private readonly options: LivePostsOptions) {
    this.now = options.now ?? Date.now;
  }

  get goneCount(): number {
    return this.gone.size;
  }

  async get(path: string): Promise<LivePost> {
    const post = await inTime(this.startedFromNow(path), this.options.waitMs);
    return post ?? (this.gone.has(path) ? 'gone' : undefined);
  }

  private startedFromNow(path: string): Promise<LivePost> {
    if (this.isFailing(path)) return Promise.resolve(undefined);
    const work = this.running.get(path);
    if (work) return (work.next ??= work.result.then(() => this.startedFromNow(path)));
    if (this.running.size >= MAX_RUNNING) return Promise.resolve(undefined);
    const result = this.read(path).finally(() => this.running.delete(path));
    this.running.set(path, { result });
    return result;
  }

  private async read(path: string): Promise<LivePost> {
    try {
      const post = await this.renderChecked(path);
      this.failedAt.delete(path);
      this.gone.delete(path);
      if (post === 'gone') this.rememberGone(path);
      return post;
    } catch (error) {
      this.options.onError?.(error);
      this.recordFailure(path);
      return undefined;
    }
  }

  private async renderChecked(path: string): Promise<{ body: string } | 'gone'> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const { status, body, version } = await this.options.render(path);
      if (status === 404) return 'gone';
      if (status !== 200 || !version) throw new Error(`Rendering answered with ${status}`);
      const current = await this.options.readVersion(path);
      if (current === undefined) return 'gone';
      if (current === version) return { body };
    }
    throw new Error('The post kept changing while it was rendered');
  }

  private rememberGone(path: string): void {
    this.gone.add(path);
    for (const oldest of this.gone) {
      if (this.gone.size <= MAX_GONE) break;
      this.gone.delete(oldest);
    }
  }

  private isFailing(path: string): boolean {
    return this.now() - (this.failedAt.get(path) ?? -Infinity) < RETRY_MS;
  }

  private recordFailure(path: string): void {
    this.failedAt.delete(path);
    this.failedAt.set(path, this.now());
    for (const key of this.failedAt.keys()) {
      if (this.isFailing(key)) break;
      this.failedAt.delete(key);
    }
  }
}
