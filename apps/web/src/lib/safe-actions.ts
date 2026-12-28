function deepClone<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export interface UndoableDestructiveActionOptions<TSnapshot, TResult = void> {
  label: string;
  snapshotBefore: TSnapshot;
  apply: () => TResult;
  onRecordUndo?: (entry: { label: string; snapshot: TSnapshot }) => void;
}

export interface UndoableDestructiveActionResult<TSnapshot, TResult = void> {
  label: string;
  result: TResult;
  undo: () => TSnapshot;
}

/**
 * Capture a deep-cloned pre-action snapshot before running a destructive action,
 * record the undo entry if a callback is provided, and return an isolated `undo()`
 * function that restores a fresh clone of the captured snapshot.
 */
export function runUndoableDestructiveAction<TSnapshot, TResult = void>({
  label,
  snapshotBefore,
  apply,
  onRecordUndo,
}: UndoableDestructiveActionOptions<TSnapshot, TResult>): UndoableDestructiveActionResult<
  TSnapshot,
  TResult
> {
  const captured = deepClone(snapshotBefore);
  const result = apply();
  onRecordUndo?.({ label, snapshot: deepClone(captured) });
  return {
    label,
    result,
    undo: () => deepClone(captured),
  };
}

/**
 * Serialize up to the most recent `maxEntries` history entries to JSON.
 */
export function serializeHistoryEntries<T>(
  entries: readonly T[],
  maxEntries = 20,
): string {
  const limit = Math.floor(maxEntries);
  if (limit <= 0 || entries.length === 0) {
    return "[]";
  }
  const sliced = entries.length > limit ? entries.slice(entries.length - limit) : entries;
  return JSON.stringify(sliced);
}

/**
 * Deserialize history entries from JSON, returning `[]` on missing, non-array,
 * or corrupted input.
 */
export function deserializeHistoryEntries<T = unknown>(
  raw: string | null | undefined,
): T[] {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export interface DebouncedAutosave<T> {
  schedule: (value: T) => void;
  flush: () => void;
  cancel: () => void;
  isPending: () => boolean;
}

/**
 * Create a debounced autosave controller that coalesces rapid `schedule()` calls
 * into a single `saveFn` invocation after `delayMs`, with explicit `flush()` and `cancel()`.
 */
export function createDebouncedAutosave<T>(
  saveFn: (value: T) => void,
  delayMs = 400,
): DebouncedAutosave<T> {
  const normalizedDelay = Math.max(0, delayMs);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hasPending = false;
  let pendingValue: T | undefined;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const flush = (): void => {
    clearTimer();
    if (!hasPending) {
      return;
    }
    const valueToSave = pendingValue as T;
    hasPending = false;
    pendingValue = undefined;
    saveFn(valueToSave);
  };

  const cancel = (): void => {
    clearTimer();
    hasPending = false;
    pendingValue = undefined;
  };

  const schedule = (value: T): void => {
    hasPending = true;
    pendingValue = value;
    clearTimer();
    timer = setTimeout(flush, normalizedDelay);
  };

  const isPending = (): boolean => hasPending;

  return {
    schedule,
    flush,
    cancel,
    isPending,
  };
}
