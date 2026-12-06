import { beforeEach, describe, expect, it } from 'vitest';
import { createSeedState } from '../seed';
import {
  STORAGE_KEY,
  forceOverwriteStorage,
  loadAppState,
  readRawStorage,
  saveAppState,
} from '../storage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function createLockManagerMock() {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    request<T>(_name: string, _opts: unknown, callback: () => Promise<T>): Promise<T> {
      const next = queue.then(() => callback());
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

describe('storage safety & multi-tab revision guard (Findings #2, #6)', () => {
  beforeEach(() => {
    const mem = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: mem },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: { locks: createLockManagerMock() },
      configurable: true,
    });
  });

  it('rejects corrupt stored state without overwriting it on saveAppState', async () => {
    window.localStorage.setItem(STORAGE_KEY, '{"schemaVersion":1,"tasks":[{}]}');
    const loaded = loadAppState();
    expect(loaded.ok).toBe(false);

    const seed = createSeedState();
    const saveAttempt = await saveAppState(seed, 1);
    expect(saveAttempt.ok).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('{"schemaVersion":1,"tasks":[{}]}');
  });

  it('blocks stale-tab overwrite, concurrent interleaved writes via Web Locks, and cleared-storage overwrite', async () => {
    const tabA = createSeedState();
    const rawA = JSON.stringify(tabA);
    window.localStorage.setItem(STORAGE_KEY, rawA);

    // Concurrent interleaved writes from two tabs that both read rawA at revision 1
    const tabBNext = { ...createSeedState(), revision: 2, theme: 'dark' as const };
    const tabANext = { ...tabA, revision: 2, theme: 'light' as const };
    const [resB, resA] = await Promise.all([
      saveAppState(tabBNext, 1, rawA),
      saveAppState(tabANext, 1, rawA),
    ]);
    expect(resB.ok).toBe(true);
    expect(resA.ok).toBe(false);

    // Cleared storage while tab expects rawA is blocked
    window.localStorage.clear();
    const clearedAttempt = await saveAppState(tabANext, 1, rawA);
    expect(clearedAttempt.ok).toBe(false);

    // Reloading after clear yields null state/raw, allowing fresh seed saves to succeed
    expect(readRawStorage()).toBeNull();
    const reloadedAfterClear = loadAppState();
    expect(reloadedAfterClear).toEqual({ ok: true, data: null });

    const freshSeed = createSeedState();
    const saveAfterReload = await saveAppState(freshSeed, freshSeed.revision, null);
    expect(saveAfterReload.ok).toBe(true);
  });

  it('returns Result error instead of rejecting when navigator.locks.request fails', async () => {
    const seed = createSeedState();

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        locks: {
          request: () => Promise.reject(new Error('Lock denied')),
        },
      },
      configurable: true,
    });
    const asyncSaveErr = await saveAppState(seed, 1, null);
    expect(asyncSaveErr.ok).toBe(false);

    const asyncOverwriteErr = await forceOverwriteStorage(seed);
    expect(asyncOverwriteErr.ok).toBe(false);

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        locks: {
          request: () => {
            throw new Error('Lock API threw synchronously');
          },
        },
      },
      configurable: true,
    });
    const syncSaveErr = await saveAppState(seed, 1, null);
    expect(syncSaveErr.ok).toBe(false);
  });

  it('blocks stale corrupt-recovery tab from overwriting valid state restored by another tab', async () => {
    const rawCorrupt = '{"schemaVersion":1,"tasks":[{}]}';
    window.localStorage.setItem(STORAGE_KEY, rawCorrupt);

    // Tab B recovers by writing a valid state containing 1 handover
    const validState = createSeedState();
    const stateWithHandover = {
      ...validState,
      tasks: [
        {
          ...validState.tasks[0],
          handovers: [
            {
              id: 'ho-1',
              createdAt: '2026-12-06T00:00:00.000Z',
              taskCode: 'TASK-001',
              taskTitle: 'Recovered',
              repoOrScope: 'C:\\Repo',
              fromTool: 'antigravity' as const,
              toTool: 'chatgpt' as const,
              stage: 'spec' as const,
              verifiedFacts: [],
              approvedDecisions: [],
              openAssumptions: [],
              missingItems: [],
              currentState: 'Recovered by Tab B',
              risks: [],
              unfinishedItems: [],
              nextSteps: [],
              inspectedAreas: [],
              unverifiedAreas: [],
            },
          ],
        },
      ],
    };
    const tabBRecover = await forceOverwriteStorage(stateWithHandover, rawCorrupt);
    expect(tabBRecover.ok).toBe(true);

    // Tab A still holds rawCorrupt from initial load and clicks overwrite: must be blocked
    const freshSeed = createSeedState();
    const tabAStaleOverwrite = await forceOverwriteStorage(freshSeed, rawCorrupt);
    expect(tabAStaleOverwrite.ok).toBe(false);

    // Even without expectedCorruptRaw, forceOverwriteStorage refuses to wipe an existing valid AppState
    const blindOverwrite = await forceOverwriteStorage(freshSeed);
    expect(blindOverwrite.ok).toBe(false);

    const loaded = loadAppState();
    expect(loaded.ok).toBe(true);
    if (!loaded.ok || !loaded.data) return;
    expect(loaded.data.tasks[0].handovers.length).toBe(1);
  });
});
