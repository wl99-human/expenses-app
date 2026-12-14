import { SourceAdapterError } from './errors';
import type { RawMessage, SourceAdapter, SyncCheckpoint } from './index';

export interface FakeSourceAdapterOptions {
  readonly id?: string | undefined;
  readonly pageSize?: number | undefined;
  readonly messages?: readonly RawMessage[] | undefined;
  readonly now?: (() => string) | undefined;
}

const DEFAULT_SOURCE_ID = 'fake-source';
const DEFAULT_PAGE_SIZE = 50;

/**
 * Deterministic in-memory SourceAdapter for unit, integration, and E2E tests.
 */
export class FakeSourceAdapter implements SourceAdapter {
  readonly id: string;
  private readonly pageSize: number;
  private readonly messages: RawMessage[];
  private readonly now: () => string;
  private pendingError: Error | null = null;

  constructor(options: FakeSourceAdapterOptions = {}) {
    const id = options.id ?? DEFAULT_SOURCE_ID;
    if (id.trim().length === 0) {
      throw new Error('FakeSourceAdapter id must be a non-empty string.');
    }

    const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
    if (!Number.isInteger(pageSize) || pageSize < 1) {
      throw new Error('FakeSourceAdapter pageSize must be an integer >= 1.');
    }

    this.id = id;
    this.pageSize = pageSize;
    this.messages = [...(options.messages ?? [])];
    this.now = options.now ?? (() => new Date().toISOString());
  }

  enqueueMessages(msgs: readonly RawMessage[]): void {
    this.messages.push(...msgs);
  }

  injectNextError(err: Error): void {
    this.pendingError = err;
  }

  clearInjectedError(): void {
    this.pendingError = null;
  }

  async fetchSince(
    cp: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<{ messages: RawMessage[]; next: SyncCheckpoint }> {
    if (signal.aborted) {
      throw new SourceAdapterError('SYNC_ABORTED');
    }

    if (this.pendingError !== null) {
      const err = this.pendingError;
      this.pendingError = null;
      throw err;
    }

    const startOffset = cp === null ? 0 : this.parseCursor(cp.cursor);
    const endOffset = Math.min(startOffset + this.pageSize, this.messages.length);
    const page = this.messages.slice(startOffset, endOffset);

    return {
      messages: page,
      next: {
        sourceId: this.id,
        cursor: String(endOffset),
        updatedAt: this.now(),
      },
    };
  }

  private parseCursor(cursor: string): number {
    if (!/^\d+$/.test(cursor)) {
      throw new SourceAdapterError('CHECKPOINT_EXPIRED', 404);
    }
    const offset = Number(cursor);
    if (!Number.isSafeInteger(offset) || offset > this.messages.length) {
      throw new SourceAdapterError('CHECKPOINT_EXPIRED', 404);
    }
    return offset;
  }
}
