import { describe, expect, it } from 'vitest';
import {
  evaluateLockSafety,
  evaluateTaskReadiness,
  generateImpactProposals,
  normalizeTarget,
} from '../safety';
import { createSeedState } from '../seed';
import type { CoordinationTask, ResourceLock } from '../types';

function makeVerifiedLock(overrides: Partial<ResourceLock>): ResourceLock {
  return {
    id: 'l-1',
    key: 'cross-cli-readonly',
    label: 'CLI',
    targetPathOrProfile: 'codex exec',
    holderTool: 'none',
    writeMode: 'read-only',
    verificationStatus: 'verified',
    evidenceRef: 'checked',
    conflictNote: '',
    ...overrides,
  };
}

describe('evaluateLockSafety (Finding #4)', () => {
  it('never reports verified_safe for empty lock list or missing target/evidence/unknown holder', () => {
    expect(evaluateLockSafety([]).overall).toBe('unverified');

    const sneakyVerified = makeVerifiedLock({
      key: 'git-working-tree',
      holderTool: 'unknown',
      targetPathOrProfile: '',
      evidenceRef: '',
    });
    expect(evaluateLockSafety([sneakyVerified]).overall).toBe('unverified');
  });

  it('allows two git writers on DIFFERENT repo paths without false conflict', () => {
    const l1 = makeVerifiedLock({
      id: 'g1',
      key: 'git-working-tree',
      targetPathOrProfile: 'C:\\RepoA',
      holderTool: 'antigravity',
      writeMode: 'single-writer-git',
    });
    const l2 = makeVerifiedLock({
      id: 'g2',
      key: 'git-working-tree',
      targetPathOrProfile: 'C:\\RepoB',
      holderTool: 'codex',
      writeMode: 'single-writer-git',
    });
    expect(evaluateLockSafety([l1, l2]).overall).toBe('verified_safe');
  });

  it('detects conflict across Windows forward/back slash variants (C:/Repo vs C:\\Repo)', () => {
    const l1 = makeVerifiedLock({
      id: 'g1',
      key: 'git-working-tree',
      targetPathOrProfile: 'C:/Repo/',
      holderTool: 'antigravity',
      writeMode: 'single-writer-git',
    });
    const l2 = makeVerifiedLock({
      id: 'g2',
      key: 'git-working-tree',
      targetPathOrProfile: 'C:\\Repo\\',
      holderTool: 'codex',
      writeMode: 'sandbox-write',
    });
    expect(evaluateLockSafety([l1, l2]).overall).toBe('conflict_risk');
  });

  it('detects conflict between a verified lock and a stage write permission for a different tool', () => {
    const base = createSeedState().tasks[0];
    const task: CoordinationTask = {
      ...base,
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified',
      locks: [
        makeVerifiedLock({
          id: 'lock-git',
          key: 'git-working-tree',
          targetPathOrProfile: 'C:/Repo',
          holderTool: 'antigravity',
          writeMode: 'single-writer-git',
        }),
      ],
      stages: base.stages.map((s) =>
        s.id === 'review2' ? { ...s, ownerTool: 'codex', permission: 'single-writer-git' } : s,
      ),
    };
    expect(evaluateLockSafety(task.locks, [task]).overall).toBe('conflict_risk');
  });

  it('allows stage and lock on the same repo when held by the same tool', () => {
    const base = createSeedState().tasks[0];
    const task: CoordinationTask = {
      ...base,
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified',
      locks: [
        makeVerifiedLock({
          id: 'lock-git',
          key: 'git-working-tree',
          targetPathOrProfile: 'C:/Repo',
          holderTool: 'antigravity',
          writeMode: 'single-writer-git',
        }),
      ],
      stages: base.stages.map((s) =>
        s.id === 'execution' ? { ...s, ownerTool: 'antigravity', permission: 'single-writer-git' } : s,
      ),
    };
    expect(evaluateLockSafety(task.locks, [task]).overall).toBe('verified_safe');
  });

  it('detects conflict even if two in-memory locks share the same ID on C:/Repo vs c:\\REPO\\', () => {
    const l1 = makeVerifiedLock({
      id: 'dup-id',
      key: 'git-working-tree',
      targetPathOrProfile: 'C:/Repo',
      holderTool: 'antigravity',
      writeMode: 'single-writer-git',
    });
    const l2 = makeVerifiedLock({
      id: 'dup-id',
      key: 'git-working-tree',
      targetPathOrProfile: 'c:\\REPO\\',
      holderTool: 'codex',
      writeMode: 'single-writer-git',
    });
    expect(evaluateLockSafety([l1, l2]).overall).toBe('conflict_risk');
  });

  it('detects conflict across tasks on same Chrome Default or same Git path', () => {
    const base = createSeedState().tasks[0];
    const taskA: CoordinationTask = {
      ...base,
      id: 'tA',
      code: 'TASK-A',
      locks: [
        makeVerifiedLock({
          id: 'c1',
          key: 'chrome-default',
          label: 'Chrome Default',
          targetPathOrProfile: 'Chrome Default',
          holderTool: 'antigravity',
        }),
      ],
    };
    const taskB: CoordinationTask = {
      ...base,
      id: 'tB',
      code: 'TASK-B',
      locks: [
        makeVerifiedLock({
          id: 'c2',
          key: 'chrome-default',
          label: 'Chrome Default',
          targetPathOrProfile: 'Chrome Default',
          holderTool: 'chatgpt',
        }),
      ],
    };

    const report = evaluateLockSafety(taskA.locks, [taskA, taskB]);
    expect(report.overall).toBe('conflict_risk');
  });

  it('normalizes Windows dot segments and prefixes and detects conflict on C:/Repo vs C:/Repo/../Repo', () => {
    expect(normalizeTarget('C:/Repo/../Repo')).toBe('c:\\repo');
    expect(normalizeTarget('\\\\?\\c:\\Users\\..\\Repo\\.')).toBe('c:\\repo');
    expect(normalizeTarget('C:/Repo/..')).toBe('c:\\');
    expect(normalizeTarget('a\\..')).toBe('.');
    expect(normalizeTarget('\\\\Server\\Share\\sub\\..\\dir\\')).toBe('\\\\server\\share\\dir');

    const l1 = makeVerifiedLock({
      id: 'g1',
      key: 'git-working-tree',
      targetPathOrProfile: 'C:/Repo',
      holderTool: 'antigravity',
      writeMode: 'single-writer-git',
    });
    const l2 = makeVerifiedLock({
      id: 'g2',
      key: 'git-working-tree',
      targetPathOrProfile: 'C:/Repo/../Repo',
      holderTool: 'codex',
      writeMode: 'single-writer-git',
    });
    expect(evaluateLockSafety([l1, l2]).overall).toBe('conflict_risk');

    const base = createSeedState().tasks[0];
    const unbackedStageTask: CoordinationTask = {
      ...base,
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified',
      locks: [
        makeVerifiedLock({
          id: 'lock-cli',
          key: 'cross-cli-readonly',
        }),
      ],
      stages: base.stages.map((s) =>
        s.id === 'execution' ? { ...s, ownerTool: 'antigravity', permission: 'single-writer-git' } : s,
      ),
    };
    expect(evaluateLockSafety(unbackedStageTask.locks, [unbackedStageTask]).overall).toBe('unverified');
  });
});

describe('evaluateTaskReadiness (Finding #5)', () => {
  it('blocks acceptance when prerequisite stages are not_started, dependency is open, or arrays are empty', () => {
    const seed = createSeedState();
    const task = seed.tasks[0];
    expect(evaluateTaskReadiness(task, seed.tasks).readyForAcceptance).toBe(false);

    const stripped: CoordinationTask = {
      ...task,
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified',
      stages: [],
      locks: [],
      quotas: [],
      truthSources: [],
      dependencies: [],
      evidenceItems: [],
    };
    expect(evaluateTaskReadiness(stripped, [stripped]).readyForAcceptance).toBe(false);
  });

  it('blocks acceptance when an impactAssessment is verified without sourceRef (H04)', () => {
    const base = createSeedState().tasks[0];
    const ts = '2026-12-06T00:00:00.000Z';
    const taskWithBadAssessment: CoordinationTask = {
      ...base,
      repoOrScope: 'C:\\Repo',
      repoStatus: 'verified',
      stages: base.stages.map((s) => ({
        ...s,
        permission: 'read-only',
        status: 'completed',
        verificationStatus: 'verified',
        evidenceRef: 'ok',
      })),
      evidenceItems: [
        {
          id: 'ev-1',
          title: 'Verified',
          detail: 'ok',
          status: 'verified',
          sourceRef: 'log',
          verifiedAt: ts,
          ownerTool: 'antigravity',
        },
      ],
      dependencies: [],
      locks: [makeVerifiedLock({ id: 'l-1' })],
      quotas: base.quotas.map((q) => ({
        ...q,
        usageLevel: 'normal',
        verificationStatus: 'verified',
        lastCheckedAt: ts,
      })),
      truthSources: base.truthSources.map((src) => ({
        ...src,
        location: src.location || 'C:\\Repo\\docs\\BRIDGE.md',
        syncStatus: 'verified',
        lastVerifiedAt: ts,
      })),
      impactAssessments: [
        {
          id: 'imp-missing-ref',
          createdAt: ts,
          category: 'official_cli',
          title: 'Verified without ref',
          summary: 'Summary',
          affectedTools: ['codex'],
          sourceStatus: 'verified',
          sourceRef: '   ',
          windowsImpact: 'None',
          proposals: [],
        },
      ],
    };
    const readiness = evaluateTaskReadiness(taskWithBadAssessment, [taskWithBadAssessment]);
    expect(readiness.readyForAcceptance).toBe(false);
    expect(readiness.missingItems.some((m) => m.area === 'Đánh giá tác động')).toBe(true);
  });
});

describe('generateImpactProposals', () => {
  it('always creates pending proposals across all three impact categories', () => {
    const categories = ['official_cli', 'quota_limit', 'terms_policy'] as const;
    for (const category of categories) {
      const proposals = generateImpactProposals({
        category,
        title: `Test ${category}`,
        summary: 'Summary',
        affectedTools: ['codex', 'antigravity'],
        sourceStatus: 'unverified',
        sourceRef: '',
        windowsImpact: 'Windows impact',
      });
      expect(proposals.length).toBeGreaterThan(0);
      expect(proposals.every((p) => p.status === 'pending')).toBe(true);
    }
  });

  it('generates distinct proposal IDs with random suffix across rapid consecutive calls (M01)', () => {
    const batch1 = generateImpactProposals({
      category: 'official_cli',
      title: 'Batch 1',
      summary: 'Summary 1',
      affectedTools: ['codex'],
      sourceStatus: 'unverified',
      sourceRef: '',
      windowsImpact: '',
    });
    const batch2 = generateImpactProposals({
      category: 'official_cli',
      title: 'Batch 2',
      summary: 'Summary 2',
      affectedTools: ['codex'],
      sourceStatus: 'unverified',
      sourceRef: '',
      windowsImpact: '',
    });
    const ids1 = new Set(batch1.map((p) => p.id));
    const ids2 = new Set(batch2.map((p) => p.id));
    expect(ids1.size).toBe(batch1.length);
    expect(ids2.size).toBe(batch2.length);
    for (const id of ids1) {
      expect(ids2.has(id)).toBe(false);
    }
  });
});
