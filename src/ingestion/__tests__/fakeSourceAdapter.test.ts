import { describe, expect, it } from '@jest/globals';
import { SourceAdapterError } from '../errors';
import { FakeSourceAdapter } from '../fakeSourceAdapter';
import type { RawMessage, SourceAdapter } from '../index';

function makeRawMessages(count: number, startIndex = 1): RawMessage[] {
  return Array.from({ length: count }, (_, idx) => {
    const seq = startIndex + idx;
    return {
      sourceId: 'fake-source',
      sourceMessageId: `msg-${String(seq).padStart(3, '0')}`,
      receivedAt: `2026-12-14T10:00:${String(seq).padStart(2, '0')}.000Z`,
      from: 'paylah.alert@example.com',
      subject: `PayLah! receipt #${seq}`,
      bodyText: `You paid SGD ${seq}.00 to Kopitiam Example`,
    };
  });
}

describe('FakeSourceAdapter', () => {
  it('uses default id and pageSize and validates constructor options', async () => {
    const adapter: SourceAdapter = new FakeSourceAdapter();
    expect(adapter.id).toBe('fake-source');

    const controller = new AbortController();
    const emptyPage = await adapter.fetchSince(null, controller.signal);
    expect(emptyPage.messages).toEqual([]);
    expect(emptyPage.next.sourceId).toBe('fake-source');
    expect(emptyPage.next.cursor).toBe('0');
    expect(Number.isNaN(Date.parse(emptyPage.next.updatedAt))).toBe(false);

    // Default pageSize is 50
    const fiftyFive = new FakeSourceAdapter({
      messages: makeRawMessages(55),
    });
    const firstDefaultPage = await fiftyFive.fetchSince(null, controller.signal);
    expect(firstDefaultPage.messages).toHaveLength(50);
    expect(firstDefaultPage.next.cursor).toBe('50');

    expect(() => new FakeSourceAdapter({ id: '' })).toThrow();
    expect(() => new FakeSourceAdapter({ id: '   ' })).toThrow();
    expect(() => new FakeSourceAdapter({ pageSize: 0 })).toThrow();
    expect(() => new FakeSourceAdapter({ pageSize: -1 })).toThrow();
    expect(() => new FakeSourceAdapter({ pageSize: 1.5 })).toThrow();
    expect(() => new FakeSourceAdapter({ pageSize: Number.NaN })).toThrow();
  });

  it('paginates across multiple pages and emits empty page at tail cursor', async () => {
    const messages = makeRawMessages(5);
    const adapter = new FakeSourceAdapter({
      id: 'gmail-fake',
      pageSize: 2,
      messages,
      now: () => '2026-12-14T12:00:00.000Z',
    });
    const controller = new AbortController();

    const page1 = await adapter.fetchSince(null, controller.signal);
    expect(page1.messages.map((m) => m.sourceMessageId)).toEqual([
      'msg-001',
      'msg-002',
    ]);
    expect(page1.next).toEqual({
      sourceId: 'gmail-fake',
      cursor: '2',
      updatedAt: '2026-12-14T12:00:00.000Z',
    });

    const page2 = await adapter.fetchSince(page1.next, controller.signal);
    expect(page2.messages.map((m) => m.sourceMessageId)).toEqual([
      'msg-003',
      'msg-004',
    ]);
    expect(page2.next.cursor).toBe('4');

    const page3 = await adapter.fetchSince(page2.next, controller.signal);
    expect(page3.messages.map((m) => m.sourceMessageId)).toEqual(['msg-005']);
    expect(page3.next.cursor).toBe('5');

    const page4 = await adapter.fetchSince(page3.next, controller.signal);
    expect(page4.messages).toEqual([]);
    expect(page4.next.cursor).toBe('5');
  });

  it('delivers newly enqueued messages on subsequent incremental fetchSince calls', async () => {
    const adapter = new FakeSourceAdapter({
      pageSize: 2,
      messages: makeRawMessages(2, 1),
    });
    const controller = new AbortController();

    const initial = await adapter.fetchSince(null, controller.signal);
    expect(initial.messages.map((m) => m.sourceMessageId)).toEqual([
      'msg-001',
      'msg-002',
    ]);
    expect(initial.next.cursor).toBe('2');

    adapter.enqueueMessages(makeRawMessages(2, 3));

    const incremental = await adapter.fetchSince(
      initial.next,
      controller.signal,
    );
    expect(incremental.messages.map((m) => m.sourceMessageId)).toEqual([
      'msg-003',
      'msg-004',
    ]);
    expect(incremental.next.cursor).toBe('4');
  });

  it('throws SourceAdapterError(CHECKPOINT_EXPIRED, 404) for invalid, negative, non-integer, or out-of-bounds cursors', async () => {
    const adapter = new FakeSourceAdapter({
      messages: makeRawMessages(2),
    });
    const controller = new AbortController();
    const invalidCursors = ['', '   ', '-1', '1.5', 'abc', '3', '99999999999999999999999'];

    for (const cursor of invalidCursors) {
      let caught: unknown;
      try {
        await adapter.fetchSince(
          {
            sourceId: 'fake-source',
            cursor,
            updatedAt: '2026-12-14T12:00:00.000Z',
          },
          controller.signal,
        );
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(SourceAdapterError);
      expect((caught as SourceAdapterError).code).toBe('CHECKPOINT_EXPIRED');
      expect((caught as SourceAdapterError).httpStatus).toBe(404);
    }
  });

  it('injects an error once and supports clearing a queued error', async () => {
    const adapter = new FakeSourceAdapter({
      messages: makeRawMessages(1),
    });
    const controller = new AbortController();

    const injected = new SourceAdapterError('RATE_LIMITED', 429);
    adapter.injectNextError(injected);

    await expect(
      adapter.fetchSince(null, controller.signal),
    ).rejects.toBe(injected);

    // Cleared automatically after throwing once
    const page = await adapter.fetchSince(null, controller.signal);
    expect(page.messages).toHaveLength(1);

    // clearInjectedError() cancels a queued error
    adapter.injectNextError(new SourceAdapterError('AUTH_REQUIRED', 401));
    adapter.clearInjectedError();

    const afterClear = await adapter.fetchSince(page.next, controller.signal);
    expect(afterClear.messages).toEqual([]);
  });

  it('throws SourceAdapterError(SYNC_ABORTED) when AbortSignal is aborted', async () => {
    const adapter = new FakeSourceAdapter({
      messages: makeRawMessages(2),
    });
    const controller = new AbortController();
    controller.abort();

    let caught: unknown;
    try {
      await adapter.fetchSince(null, controller.signal);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(SourceAdapterError);
    expect((caught as SourceAdapterError).code).toBe('SYNC_ABORTED');
  });
});
