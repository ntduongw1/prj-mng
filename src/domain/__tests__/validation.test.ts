import { describe, expect, it } from 'vitest';
import { createSeedState } from '../seed';
import { validateAppState, validateCoordinationTask } from '../validation';

describe('runtime validation (Finding #2)', () => {
  it('rejects malformed task payloads without throwing', () => {
    const cases: unknown[] = [
      null,
      {},
      { id: 'x', stages: [] },
      { tasks: [null] },
      { ...createSeedState().tasks[0], repoOrScope: 42 },
      { ...createSeedState().tasks[0], evidenceItems: {} },
    ];

    for (const c of cases) {
      const res = validateCoordinationTask(c);
      expect(res.ok).toBe(false);
    }
  });

  it('rejects unsupported schemaVersion (including non-primitive objects), duplicate task IDs, and invalid decisionOutcome', () => {
    const seed = createSeedState();
    const badVersion = validateAppState({ ...seed, schemaVersion: 999 });
    expect(badVersion.ok).toBe(false);

    const nullToStringVersion = validateAppState({ ...seed, schemaVersion: { toString: null } });
    expect(nullToStringVersion.ok).toBe(false);

    const dupTasks = validateAppState({
      ...seed,
      tasks: [seed.tasks[0], { ...seed.tasks[0] }],
    });
    expect(dupTasks.ok).toBe(false);

    const badOutcome = validateAppState({
      ...seed,
      tasks: [
        {
          ...seed.tasks[0],
          auditLog: [
            {
              ...seed.tasks[0].auditLog[0],
              decisionOutcome: 'maybe',
            },
          ],
        },
      ],
    });
    expect(badOutcome.ok).toBe(false);

    const badTasks = validateAppState({ ...seed, tasks: [{}] });
    expect(badTasks.ok).toBe(false);
  });

  it('accepts valid seed AppState and rejects duplicate lock IDs', () => {
    const seed = createSeedState();
    const res = validateAppState(seed);
    expect(res.ok).toBe(true);

    const dupLockTask = {
      ...seed.tasks[0],
      locks: [seed.tasks[0].locks[0], { ...seed.tasks[0].locks[0] }],
    };
    expect(validateCoordinationTask(dupLockTask).ok).toBe(false);
  });

  it('rejects duplicate quota.tool entries in a task', () => {
    const seed = createSeedState();
    const dupQuotaTask = {
      ...seed.tasks[0],
      quotas: [seed.tasks[0].quotas[0], { ...seed.tasks[0].quotas[0] }],
    };
    const res = validateCoordinationTask(dupQuotaTask);
    expect(res.ok).toBe(false);
  });

  it('rejects duplicate affectedTools in impactAssessments (M06)', () => {
    const seed = createSeedState();
    const dupToolsTask = {
      ...seed.tasks[0],
      impactAssessments: [
        {
          id: 'imp-dup-tools',
          createdAt: '2026-12-06T00:00:00.000Z',
          category: 'official_cli' as const,
          title: 'Dup tools',
          summary: 'Summary',
          affectedTools: ['codex', 'codex'],
          sourceStatus: 'unverified' as const,
          sourceRef: '',
          windowsImpact: 'None',
          proposals: [],
        },
      ],
    };
    const res = validateCoordinationTask(dupToolsTask);
    expect(res.ok).toBe(false);
  });
});
