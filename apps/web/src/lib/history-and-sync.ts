export interface HistoryEntry<T> {
  index: number;
  label: string;
  timestampMs: number;
  state: T;
}

export interface NamedHistoryStackOptions {
  /** Maximum number of states retained in the history stack (defaults to 50). */
  maxEntries?: number;
  /** Optional clock override for deterministic tests. */
  now?: () => number;
}

interface StoredHistoryEntry<T> {
  label: string;
  timestampMs: number;
  state: T;
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Named undo/redo history stack with deep-cloned snapshots, jump-to-state,
 * forward-branch truncation on push after undo, and capped capacity.
 */
export class NamedHistoryStack<T> {
  private readonly maxEntries: number;
  private readonly now: () => number;
  private entries: StoredHistoryEntry<T>[] = [];
  private cursor = -1;

  constructor(options: NamedHistoryStackOptions = {}) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries ?? 50));
    this.now = options.now ?? (() => Date.now());
  }

  get size(): number {
    return this.entries.length;
  }

  get currentIndex(): number {
    return this.cursor;
  }

  get canUndo(): boolean {
    return this.cursor > 0;
  }

  get canRedo(): boolean {
    return this.cursor >= 0 && this.cursor < this.entries.length - 1;
  }

  /**
   * Push a new named snapshot. Truncates any redo branch after the current
   * cursor and evicts the oldest entries when exceeding `maxEntries`.
   */
  push(label: string, state: T): HistoryEntry<T> {
    if (this.cursor < this.entries.length - 1) {
      this.entries.splice(this.cursor + 1);
    }

    const entry: StoredHistoryEntry<T> = {
      label,
      timestampMs: this.now(),
      state: deepClone(state),
    };
    this.entries.push(entry);

    if (this.entries.length > this.maxEntries) {
      const overflow = this.entries.length - this.maxEntries;
      this.entries.splice(0, overflow);
    }

    this.cursor = this.entries.length - 1;
    return {
      index: this.cursor,
      label: entry.label,
      timestampMs: entry.timestampMs,
      state: deepClone(entry.state),
    };
  }

  /** Move back one entry and return a cloned copy of the state, or `null` if at the start. */
  undo(): T | null {
    if (!this.canUndo) {
      return null;
    }
    this.cursor -= 1;
    return deepClone(this.entries[this.cursor].state);
  }

  /** Move forward one entry and return a cloned copy of the state, or `null` if at the tip. */
  redo(): T | null {
    if (!this.canRedo) {
      return null;
    }
    this.cursor += 1;
    return deepClone(this.entries[this.cursor].state);
  }

  /** Jump directly to a history index and return a cloned copy of its state, or `null` if out of range. */
  jumpTo(index: number): T | null {
    if (!Number.isInteger(index) || index < 0 || index >= this.entries.length) {
      return null;
    }
    this.cursor = index;
    return deepClone(this.entries[this.cursor].state);
  }

  /** Return deep-cloned copies of all entries in chronological order. */
  listEntries(): HistoryEntry<T>[] {
    return this.entries.map((entry, index) => ({
      index,
      label: entry.label,
      timestampMs: entry.timestampMs,
      state: deepClone(entry.state),
    }));
  }

  /** Return a deep-cloned copy of the active state, or `null` if the stack is empty. */
  current(): T | null {
    if (this.cursor < 0 || this.cursor >= this.entries.length) {
      return null;
    }
    return deepClone(this.entries[this.cursor].state);
  }

  /** Reset the stack to empty. */
  clear(): void {
    this.entries = [];
    this.cursor = -1;
  }
}

export type SyncItemKind = "draft" | "share-link";

export interface SyncQueueItem<TPayload = unknown> {
  id: string;
  kind: SyncItemKind;
  payload: TPayload;
  attempts: number;
  createdAtMs: number;
}

export interface EnqueueSyncItemInput<TPayload = unknown> {
  id: string;
  kind: SyncItemKind;
  payload: TPayload;
  createdAtMs?: number;
}

export interface SyncDrainResult<TPayload = unknown> {
  succeeded: SyncQueueItem<TPayload>[];
  failed: SyncQueueItem<TPayload>[];
  remaining: number;
}

export interface OfflineSyncQueueOptions {
  /** Optional clock override for deterministic tests. */
  now?: () => number;
}

function cloneSyncItem<TPayload>(
  item: SyncQueueItem<TPayload>,
): SyncQueueItem<TPayload> {
  return {
    id: item.id,
    kind: item.kind,
    payload: deepClone(item.payload),
    attempts: item.attempts,
    createdAtMs: item.createdAtMs,
  };
}

/**
 * In-memory FIFO queue for offline `"draft"` and `"share-link"` sync operations.
 * Failed items remain queued with an incremented `attempts` count for retry.
 */
export class OfflineSyncQueue {
  private readonly now: () => number;
  private items: SyncQueueItem[] = [];

  constructor(options: OfflineSyncQueueOptions = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  get size(): number {
    return this.items.length;
  }

  enqueue<TPayload = unknown>(
    input: EnqueueSyncItemInput<TPayload>,
  ): SyncQueueItem<TPayload> {
    const item: SyncQueueItem<TPayload> = {
      id: input.id,
      kind: input.kind,
      payload: deepClone(input.payload),
      attempts: 0,
      createdAtMs: input.createdAtMs ?? this.now(),
    };
    this.items.push(item);
    return cloneSyncItem(item);
  }

  list(): SyncQueueItem[] {
    return this.items.map((item) => cloneSyncItem(item));
  }

  clear(): void {
    this.items = [];
  }

  /**
   * Drain queued items in FIFO order via an injectable `sender`.
   * Items that throw/reject stay queued with `attempts` incremented by 1.
   */
  async drain(
    sender: (item: SyncQueueItem) => Promise<void> | void,
  ): Promise<SyncDrainResult> {
    const batch = this.items;
    this.items = [];

    const succeeded: SyncQueueItem[] = [];
    const failed: SyncQueueItem[] = [];
    const retryQueue: SyncQueueItem[] = [];

    for (const item of batch) {
      try {
        await sender(cloneSyncItem(item));
        succeeded.push(cloneSyncItem(item));
      } catch {
        const retried: SyncQueueItem = {
          ...item,
          attempts: item.attempts + 1,
        };
        retryQueue.push(retried);
        failed.push(cloneSyncItem(retried));
      }
    }

    // Preserve failed items before anything enqueued concurrently during drain.
    this.items = [...retryQueue, ...this.items];

    return {
      succeeded,
      failed,
      remaining: this.items.length,
    };
  }
}
