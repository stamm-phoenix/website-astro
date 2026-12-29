import { createHash } from 'node:crypto';

/** A rendered page, the same for every visitor. */
export interface RenderedPage {
  body: string;
  etag: string;
}

/**
 * The same for two renderings of the same content, so browsers keep their copy. Every rendering
 * gives the logo new IDs (BrandMark.astro); they mean nothing, hence a weak tag.
 */
function etagOf(body: string): string {
  const content = body.replace(/phoenix-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-/g, 'phoenix-');
  return `W/"${createHash('sha256').update(content).digest('base64url').slice(0, 22)}"`;
}

/**
 * `fresh`: current. `stale`: older, but from the last minutes and from after the last known change.
 * `outdated`: older than that, because the page cannot be rendered.
 */
type PageState = 'fresh' | 'stale' | 'outdated';

export interface LivePageAnswer {
  /** `gone`: the page does not exist */
  page: RenderedPage | 'gone';
  state: PageState;
}

interface Entry {
  page: RenderedPage | 'gone';
  generation: number;
  renderedAt: number;
}

interface Pending {
  generation: number;
  result: Promise<void>;
}

export interface LivePageCacheOptions {
  /** Status and HTML of a page; anything but 200 and 404 counts as a failure */
  render: (path: string) => Promise<{ status: number; body: string }>;
  onError?: (error: unknown) => void;
  now?: () => number;
  /** How long a visitor waits before the last copy or the baked page answers */
  waitMs?: number;
}

/** Changes without a Pflege form, and those saved by another replica, appear after this time. */
export const FRESH_MS = 60_000;
/** Until then an older copy answers while a new one is rendered; later the visitor waits. */
const STALE_MS = 5 * 60_000;
/** After a failure nobody waits for the next attempt at that page. */
export const RETRY_MS = 15_000;
/** Anybody can ask for posts that never existed; the oldest of them are forgotten. */
const MAX_ENTRIES = 1_000;

/** The last rendering of each page. `invalidate` makes the next visitor wait for a new one. */
export class LivePageCache {
  private readonly entries = new Map<string, Entry>();
  private readonly pending = new Map<string, Pending>();
  /** Oldest failure first */
  private readonly failedAt = new Map<string, number>();
  private generation = 0;
  private readonly now: () => number;

  constructor(private readonly options: LivePageCacheOptions) {
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.entries.size;
  }

  invalidate(): void {
    this.generation++;
    this.failedAt.clear();
  }

  /** `undefined`: the page could not be rendered in time and there is no copy of it. */
  async get(path: string): Promise<LivePageAnswer | undefined> {
    const known = this.stored(path);
    if (known?.state === 'fresh' || this.isFailing(path)) return known;
    const refresh = this.refresh(path);
    if (known?.state === 'stale') return known;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.options.waitMs ?? 2_500);
    });
    await Promise.race([refresh, timeout]);
    clearTimeout(timer);
    return this.stored(path);
  }

  private stored(path: string): LivePageAnswer | undefined {
    const entry = this.entries.get(path);
    if (!entry) return undefined;
    const age = entry.generation === this.generation ? this.now() - entry.renderedAt : Infinity;
    const state = age < FRESH_MS ? 'fresh' : age < STALE_MS ? 'stale' : 'outdated';
    return { page: entry.page, state };
  }

  private isFailing(path: string): boolean {
    return this.now() - (this.failedAt.get(path) ?? -Infinity) < RETRY_MS;
  }

  private refresh(path: string): Promise<void> {
    const { generation } = this;
    const running = this.pending.get(path);
    if (running?.generation === generation) return running.result;
    const result = this.render(path, generation).finally(() => {
      if (this.pending.get(path)?.result === result) this.pending.delete(path);
    });
    this.pending.set(path, { generation, result });
    return result;
  }

  private async render(path: string, generation: number): Promise<void> {
    // What the page shows was read after this moment, however long the rendering takes
    const renderedAt = this.now();
    let page: Entry['page'] | undefined;
    try {
      const { status, body } = await this.options.render(path);
      if (status === 404) page = 'gone';
      else if (status === 200) page = { body, etag: etagOf(body) };
      else throw new Error(`Rendering answered with ${status}`);
    } catch (error) {
      this.options.onError?.(error);
    }
    // Something changed meanwhile: this result could bring back what was just removed
    if (generation !== this.generation) {
      if (this.entries.get(path)?.generation !== this.generation) await this.refresh(path);
      return;
    }
    if (page) this.store(path, { page, generation, renderedAt });
    else this.recordFailure(path);
  }

  private store(path: string, entry: Entry): void {
    this.failedAt.delete(path);
    this.entries.delete(path);
    this.entries.set(path, entry);
    for (const [key, { page }] of this.entries) {
      if (this.entries.size <= MAX_ENTRIES) break;
      if (page === 'gone') this.entries.delete(key);
    }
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
